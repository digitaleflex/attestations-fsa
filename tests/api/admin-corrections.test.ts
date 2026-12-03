import { vi, describe, it, expect, beforeEach } from "vitest";

const db = vi.hoisted(() => {
  // La transaction fournit son propre client : les écritures probantes et le
  // statut de la réclamation doivent passer par CE client, pas par `prisma`.
  const tx = {
    user: { update: vi.fn() },
    reclamation: { update: vi.fn() },
    attestation: { findFirst: vi.fn(), updateMany: vi.fn() },
  };
  return {
    tx,
    transaction: vi.fn(async (cb: (client: typeof tx) => unknown) => cb(tx)),
    reclamationFindMany: vi.fn(),
    reclamationFindUnique: vi.fn(),
    reclamationUpdate: vi.fn(),
  };
});

vi.mock("@/lib/prisma", () => ({
  prisma: {
    reclamation: {
      findMany: db.reclamationFindMany,
      findUnique: db.reclamationFindUnique,
      update: db.reclamationUpdate,
    },
    attestation: {
      findFirst: db.tx.attestation.findFirst,
      updateMany: db.tx.attestation.updateMany,
    },
    $transaction: db.transaction,
  },
}));

const deps = vi.hoisted(() => {
  class ProofMutationError extends Error {
    code: string;
    constructor(message: string, code: string) {
      super(message);
      this.name = "ProofMutationError";
      this.code = code;
    }
  }
  return {
    ProofMutationError,
    getAdminUser: vi.fn(),
    createAuditLog: vi.fn(),
    createNotification: vi.fn(),
    applyProofMutation: vi.fn(),
  };
});

vi.mock("@/lib/auth", () => ({ getAdminUser: deps.getAdminUser }));
vi.mock("@/lib/audit", () => ({ createAuditLog: deps.createAuditLog }));
vi.mock("@/lib/notifications", () => ({
  createNotification: deps.createNotification,
}));
vi.mock("@/lib/attestations/proof-mutation", () => ({
  applyProofMutation: deps.applyProofMutation,
  ProofMutationError: deps.ProofMutationError,
}));

import { GET, PATCH } from "../../app/api/admin/corrections/route";

function callGet() {
  return GET(new Request("http://localhost/api/admin/corrections"));
}

function callPatch(body: unknown) {
  return PATCH(
    new Request("http://localhost/api/admin/corrections", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }),
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  db.transaction.mockImplementation(async (cb) => cb(db.tx));
  deps.getAdminUser.mockResolvedValue({ id: "admin-1" } as never);
  deps.createAuditLog.mockResolvedValue(undefined as never);
  deps.createNotification.mockResolvedValue(undefined as never);
  deps.applyProofMutation.mockResolvedValue({
    id: "att-1",
    resealed: true,
    pdfRegenerated: true,
    sealHash: "a".repeat(64),
    pdfKey: "attestations/corr-1/v2.pdf",
    pdfVersion: 2,
    status: "VALIDATED",
  } as never);
  db.reclamationFindMany.mockResolvedValue([] as never);
  db.reclamationFindUnique.mockResolvedValue({
    id: "corr-1",
    userId: "user-1",
    type: "CORRECTION",
    field: "fullName",
    newValue: "Alice Dupont",
    attestationId: "att-1",
    user: { id: "user-1" },
    attestation: { id: "att-1" },
  } as never);
  db.reclamationUpdate.mockResolvedValue({ id: "corr-1", status: "APPROVED" } as never);
  db.tx.user.update.mockResolvedValue({ id: "user-1" } as never);
  db.tx.reclamation.update.mockResolvedValue({ id: "corr-1", status: "APPROVED" } as never);
  db.tx.attestation.findFirst.mockResolvedValue({ id: "att-1" } as never);
  db.tx.attestation.updateMany.mockResolvedValue({ count: 1 } as never);
});

describe("GET /api/admin/corrections (#137)", () => {
  it("401 si non admin", async () => {
    deps.getAdminUser.mockResolvedValue(null as never);
    const res = await callGet();
    expect(res.status).toBe(401);
  });

  it("retourne la liste des demandes", async () => {
    const res = await callGet();
    expect(res.status).toBe(200);
    expect(db.reclamationFindMany).toHaveBeenCalled();
  });
});

describe("PATCH /api/admin/corrections (#137)", () => {
  it("401 si non admin", async () => {
    deps.getAdminUser.mockResolvedValue(null as never);
    const res = await callPatch({ id: "corr-1", status: "APPROVED" });
    expect(res.status).toBe(401);
    expect(deps.applyProofMutation).not.toHaveBeenCalled();
  });

  it("400 si données manquantes", async () => {
    const res = await callPatch({ id: "corr-1" });
    expect(res.status).toBe(400);
    expect(deps.applyProofMutation).not.toHaveBeenCalled();
  });

  it("404 si demande introuvable", async () => {
    db.reclamationFindUnique.mockResolvedValue(null as never);
    const res = await callPatch({ id: "corr-x", status: "APPROVED" });
    expect(res.status).toBe(404);
  });

  it("REJECTED → met à jour le statut sans toucher au profil", async () => {
    db.reclamationUpdate.mockResolvedValue({ id: "corr-1", status: "REJECTED" } as never);
    const res = await callPatch({ id: "corr-1", status: "REJECTED" });
    expect(res.status).toBe(200);
    expect(db.reclamationUpdate).toHaveBeenCalledWith({
      where: { id: "corr-1" },
      data: { status: "REJECTED" },
    });
    expect(db.tx.user.update).not.toHaveBeenCalled();
    expect(deps.applyProofMutation).not.toHaveBeenCalled();
  });

  it("APPROVED → profil + rescellement v2 via applyProofMutation, dans la transaction", async () => {
    const res = await callPatch({ id: "corr-1", status: "APPROVED" });
    expect(res.status).toBe(200);

    expect(db.transaction).toHaveBeenCalledTimes(1);
    expect(db.tx.user.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "user-1" },
        data: { name: "Alice Dupont" },
      }),
    );
    // Le champ scellé est muté uniquement par le point unique de mutation.
    expect(deps.applyProofMutation).toHaveBeenCalledWith(
      { attestationId: "att-1", patch: { fullName: "Alice Dupont" } },
      db.tx,
    );
    expect(db.tx.reclamation.update).toHaveBeenCalledWith({
      where: { id: "corr-1" },
      data: { status: "APPROVED" },
    });
    expect(db.reclamationUpdate).not.toHaveBeenCalled();

    // La réclamation ne devient APPROVED qu'après le rescellement, et la
    // notification de succès part après la transaction.
    const resealOrder = deps.applyProofMutation.mock.invocationCallOrder[0];
    const approvalOrder = db.tx.reclamation.update.mock.invocationCallOrder[0];
    const notificationOrder = deps.createNotification.mock.invocationCallOrder[0];
    expect(resealOrder).toBeLessThan(approvalOrder);
    expect(approvalOrder).toBeLessThan(notificationOrder);
  });

  it("409 si rescellement concurrent : ni APPROVED ni notification", async () => {
    deps.applyProofMutation.mockRejectedValue(
      new deps.ProofMutationError("mutation concurrente", "CONCURRENT_MUTATION"),
    );
    const res = await callPatch({ id: "corr-1", status: "APPROVED" });
    expect(res.status).toBe(409);
    expect(db.tx.reclamation.update).not.toHaveBeenCalled();
    expect(deps.createNotification).not.toHaveBeenCalled();
  });

  it("503 si sceau indisponible : ni APPROVED ni notification", async () => {
    deps.applyProofMutation.mockRejectedValue(
      new deps.ProofMutationError("sceau indisponible", "SEAL_UNAVAILABLE"),
    );
    const res = await callPatch({ id: "corr-1", status: "APPROVED" });
    expect(res.status).toBe(503);
    expect(db.tx.reclamation.update).not.toHaveBeenCalled();
    expect(deps.createNotification).not.toHaveBeenCalled();
  });

  it("404 si l'attestation cible a disparu : aucune approbation", async () => {
    deps.applyProofMutation.mockRejectedValue(
      new deps.ProofMutationError("attestation introuvable", "NOT_FOUND"),
    );
    const res = await callPatch({ id: "corr-1", status: "APPROVED" });
    expect(res.status).toBe(404);
    expect(db.tx.reclamation.update).not.toHaveBeenCalled();
  });
});
