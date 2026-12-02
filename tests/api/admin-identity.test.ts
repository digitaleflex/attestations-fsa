/**
 * #451 — file de revue d'identité et garde-fous serveur.
 *
 * L'interface admin n'est qu'une commodité : l'autorisation, la validation du
 * motif et la traçabilité sont vérifiées ici, au niveau des routes.
 */
import { vi, describe, it, expect, beforeEach } from "vitest";

const db = vi.hoisted(() => ({
  getAdminUser: vi.fn(),
  userFindMany: vi.fn(),
  userFindUnique: vi.fn(),
  userUpdate: vi.fn(),
  sessionFindMany: vi.fn(),
  getSignedUrl: vi.fn(),
  createAuditLog: vi.fn(),
  createNotification: vi.fn(),
  issueExamAttestation: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    user: {
      findMany: db.userFindMany,
      findUnique: db.userFindUnique,
      update: db.userUpdate,
      count: vi.fn(async () => 0),
    },
    examSession: {
      findMany: db.sessionFindMany,
    },
  },
}));

vi.mock("@/lib/auth", () => ({ getAdminUser: db.getAdminUser }));
vi.mock("@/lib/storage", () => ({
  getStorage: () => ({ getSignedUrl: db.getSignedUrl }),
}));
vi.mock("@/lib/audit", () => ({ createAuditLog: db.createAuditLog }));
vi.mock("@/lib/notifications", () => ({
  createNotification: db.createNotification,
}));
vi.mock("@/lib/attestations/issue", () => ({
  issueExamAttestation: db.issueExamAttestation,
}));

import { GET } from "../../app/api/admin/identity/route";
import { PATCH } from "../../app/api/admin/users/[id]/identity/route";
import { makeRequest } from "../helpers/request";

function callGet(status = "PENDING", extra = "") {
  return GET(
    new Request(`http://localhost/api/admin/identity?status=${status}${extra}`),
  );
}

function callPatch(body: unknown, id = "user-1") {
  return PATCH(makeRequest(body), { params: Promise.resolve({ id }) });
}

beforeEach(() => {
  vi.clearAllMocks();
  db.getAdminUser.mockResolvedValue({ id: "admin-1", role: "admin" } as never);
  db.userFindMany.mockResolvedValue([] as never);
  db.userFindUnique.mockResolvedValue({
    id: "user-1",
    name: "Alice",
  } as never);
  db.userUpdate.mockResolvedValue({} as never);
  db.getSignedUrl.mockResolvedValue("https://storage.test/signed" as never);
  db.createAuditLog.mockResolvedValue(undefined as never);
  db.createNotification.mockResolvedValue(undefined as never);
  db.sessionFindMany.mockResolvedValue([] as never);
  db.issueExamAttestation.mockResolvedValue({ created: false } as never);
});

describe("GET /api/admin/identity — file de revue", () => {
  it("refuse un non-admin et ne signe aucun document", async () => {
    db.getAdminUser.mockResolvedValue(null as never);
    const res = await callGet();
    expect(res.status).toBe(401);
    expect(db.userFindMany).not.toHaveBeenCalled();
    expect(db.getSignedUrl).not.toHaveBeenCalled();
  });

  it("refuse un statut inconnu", async () => {
    const res = await callGet("HACKED");
    expect(res.status).toBe(400);
  });

  it("renvoie une URL signée mais jamais la clé de stockage", async () => {
    db.userFindMany.mockResolvedValue([
      {
        id: "user-1",
        name: "Alice",
        email: "alice@example.test",
        birthDate: new Date("2000-01-02"),
        birthPlace: "Cotonou",
        addressStreet: "Rue 1",
        addressCity: "Cotonou",
        addressCountry: "Bénin",
        identityDocType: "CNI",
        identityDocKey: "identites/secret-key.jpg",
        identityStatus: "PENDING",
        identitySubmittedAt: new Date("2026-12-01"),
        identityVerifiedAt: null,
        identityRejectReason: null,
      },
    ] as never);

    const res = await callGet();
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.users).toHaveLength(1);
    expect(body.users[0].previewUrl).toBe("https://storage.test/signed");
    expect(body.users[0]).not.toHaveProperty("identityDocKey");
    expect(JSON.stringify(body)).not.toContain("identites/secret-key.jpg");
  });

  it("ne bloque pas la file si une signature échoue", async () => {
    db.userFindMany.mockResolvedValue([
      {
        id: "user-1",
        name: "Alice",
        identityDocType: "CNI",
        identityDocKey: "identites/doc.jpg",
        identityStatus: "PENDING",
      },
    ] as never);
    db.getSignedUrl.mockRejectedValue(new Error("storage down") as never);

    const res = await callGet();
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.users[0].previewUrl).toBeNull();
    expect(body.users[0].hasDocument).toBe(true);
    expect(body.users[0].previewError).toBe(true);
  });

  it("file À vérifier : seuls les vrais dépôts (jamais les comptes jamais déposés)", async () => {
    db.userFindMany.mockResolvedValue([] as never);

    const res = await callGet("PENDING");
    expect(res.status).toBe(200);
    // Le statut par défaut en base est PENDING : sans ce filtre, chaque
    // compte jamais déposé polluait la file avec « Aperçu indisponible ».
    expect(db.userFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ identitySubmittedAt: { not: null } }),
      }),
    );
    const body = await res.json();
    expect(body.total).toBeDefined();
  });

  it("recherche par nom ou e-mail", async () => {
    db.userFindMany.mockResolvedValue([] as never);

    const res = await callGet("PENDING", "&q=alice");
    expect(res.status).toBe(200);
    expect(db.userFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          OR: expect.arrayContaining([
            { name: { contains: "alice", mode: "insensitive" } },
            { email: { contains: "alice", mode: "insensitive" } },
          ]),
        }),
      }),
    );
  });

  it("sans pièce : hasDocument faux, sans tentative de signature", async () => {
    db.userFindMany.mockResolvedValue([
      { id: "user-9", name: "Sans pièce", identityDocKey: null, identityStatus: "VERIFIED" },
    ] as never);

    const res = await callGet("VERIFIED");
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.users[0]).toMatchObject({ hasDocument: false, previewUrl: null, previewError: false });
    expect(db.getSignedUrl).not.toHaveBeenCalled();
  });
});

describe("PATCH /api/admin/users/[id]/identity — décision", () => {
  it("refuse un non-admin avant toute lecture du candidat", async () => {
    db.getAdminUser.mockResolvedValue(null as never);
    const res = await callPatch({ action: "VERIFY" });
    expect(res.status).toBe(401);
    expect(db.userFindUnique).not.toHaveBeenCalled();
    expect(db.userUpdate).not.toHaveBeenCalled();
  });

  it("refuse un rejet sans motif suffisant", async () => {
    const res = await callPatch({ action: "REJECT", reason: "court" });
    expect(res.status).toBe(400);
    expect(db.userUpdate).not.toHaveBeenCalled();
  });

  it("vérifie une identité et trace la décision", async () => {
    const res = await callPatch({ action: "VERIFY" });
    expect(res.status).toBe(200);
    expect(db.userUpdate).toHaveBeenCalledWith({
      where: { id: "user-1" },
      data: expect.objectContaining({
        identityStatus: "VERIFIED",
        identityVerifiedAt: expect.any(Date),
        identityRejectReason: null,
      }),
    });
    expect(db.createAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({ action: "IDENTITY_VERIFY", resourceId: "user-1" }),
    );
    expect(db.createNotification).toHaveBeenCalledWith(
      expect.objectContaining({ userId: "user-1", title: "Identité vérifiée" }),
    );
  });

  it("vérification : émet les attestations en attente (rattrapage)", async () => {
    db.sessionFindMany.mockResolvedValue([{ id: "sess-1" }, { id: "sess-2" }] as never);
    db.issueExamAttestation.mockResolvedValue({ created: true } as never);

    const res = await callPatch({ action: "VERIFY" });

    expect(res.status).toBe(200);
    expect(db.sessionFindMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ userId: "user-1", status: "GRADED" }) }),
    );
    expect(db.issueExamAttestation).toHaveBeenCalledWith("sess-1");
    expect(db.issueExamAttestation).toHaveBeenCalledWith("sess-2");
    const body = await res.json();
    expect(body.attestationsIssued).toBe(2);
  });

  it("rejette avec un motif et notifie le candidat", async () => {
    const res = await callPatch({
      action: "REJECT",
      reason: "La photo de la pièce est illisible.",
    });
    expect(res.status).toBe(200);
    expect(db.userUpdate).toHaveBeenCalledWith({
      where: { id: "user-1" },
      data: {
        identityStatus: "REJECTED",
        identityVerifiedAt: null,
        identityRejectReason: "La photo de la pièce est illisible.",
      },
    });
    expect(db.createAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "IDENTITY_REJECT",
        newValue: { reason: "La photo de la pièce est illisible." },
      }),
    );
    expect(db.createNotification).toHaveBeenCalledWith(
      expect.objectContaining({ userId: "user-1", title: "Pièce d'identité refusée" }),
    );
  });
});
