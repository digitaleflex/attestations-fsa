import { vi, describe, it, expect, beforeEach, afterEach } from "vitest";

const db = vi.hoisted(() => ({
  attestationFindUnique: vi.fn(),
  attestationUpdate: vi.fn(),
  attestationUpdateMany: vi.fn(),
  attestationDelete: vi.fn(),
  formationFindFirst: vi.fn(),
  formationFindMany: vi.fn(async () => []),
  formationCreate: vi.fn(),
  examSessionFindFirst: vi.fn(),
  examSessionFindUnique: vi.fn(),
  userFindUnique: vi.fn(),
  generateOfficialPdf: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    attestation: {
      findUnique: db.attestationFindUnique,
      update: db.attestationUpdate,
      updateMany: db.attestationUpdateMany,
      delete: db.attestationDelete,
    },
    formation: {
      findFirst: db.formationFindFirst,
      findMany: db.formationFindMany,
      create: db.formationCreate,
    },
    examSession: {
      findFirst: db.examSessionFindFirst,
      findUnique: db.examSessionFindUnique,
    },
    user: { findUnique: db.userFindUnique },
  },
}));

const deps = vi.hoisted(() => ({
  getCurrentUser: vi.fn(),
  getAdminUser: vi.fn(),
  createNotification: vi.fn(),
  notifyAllAdmins: vi.fn(),
  createAuditLog: vi.fn(),
}));

vi.mock("@/lib/auth", () => ({
  getCurrentUser: deps.getCurrentUser,
  getAdminUser: deps.getAdminUser,
}));
vi.mock("@/lib/notifications", () => ({
  createNotification: deps.createNotification,
  notifyAllAdmins: deps.notifyAllAdmins,
}));
vi.mock("@/lib/audit", () => ({ createAuditLog: deps.createAuditLog }));
vi.mock("@/lib/attestations/pdf", () => ({
  generateOfficialPdf: db.generateOfficialPdf,
  OfficialPdfUnavailableError: class OfficialPdfUnavailableError extends Error {},
}));

import { GET, PATCH, DELETE } from "../../app/api/attestations/[id]/route";
import { makeRequest } from "../helpers/request";

function makeAttestation(overrides: Record<string, unknown> = {}) {
  return {
    id: "att-1",
    userId: "user-1",
    formationId: "formation-1",
    // La route inclut toujours `formation` (select) : le mock la fournit,
    // sinon `newFormationName ?? formation.name` lève un TypeError.
    formation: { name: "Pisciculture" },
    status: "VALIDATED",
    code: "FSA-2026-M09-00001-abcde",
    fullName: "Alice Dupont",
    // Garde de concurrence du PATCH : l'écriture est conditionnée à l'ancien sceau.
    sealHash: "a".repeat(64),
    sealVersion: 1,
    ...overrides,
  };
}

function callGet() {
  return GET(makeRequest({}), { params: Promise.resolve({ id: "att-1" }) });
}

function callPatch(body: unknown) {
  return PATCH(makeRequest(body, { "x-forwarded-for": "1.2.3.4" }), {
    params: Promise.resolve({ id: "att-1" }),
  });
}

// #299 — la suppression physique est remplacée par une suppression LOGIQUE.
// Le détail du nouveau contrat (motif obligatoire, révocation publique,
// notification des anonymes) est couvert par tests/api/attestation-soft-delete-299.test.ts.
function callDelete(body: unknown = { reason: "Erreur de saisie" }) {
  return DELETE(makeRequest(body, { "x-forwarded-for": "1.2.3.4" }), {
    params: Promise.resolve({ id: "att-1" }),
  });
}

// Sceau déterministe : les tests de rescellement exigent une clé (aucune
// fuite d'un autre fichier de test ne doit décider du résultat).
beforeEach(() => {
  process.env.CERT_SEAL_SECRET = "by-id-test-secret-0123456789abcdef";
  vi.clearAllMocks();
  deps.getCurrentUser.mockResolvedValue({ id: "user-1" } as never);
  deps.getAdminUser.mockResolvedValue(null as never);
  deps.createNotification.mockResolvedValue(undefined as never);
  deps.createAuditLog.mockResolvedValue(undefined as never);
  db.attestationFindUnique.mockResolvedValue(makeAttestation() as never);
  db.attestationUpdate.mockResolvedValue(
    makeAttestation({ status: "VALIDATED" }) as never,
  );
  db.attestationUpdateMany.mockResolvedValue({ count: 1 } as never);
  db.attestationDelete.mockResolvedValue(makeAttestation() as never);
  db.examSessionFindFirst.mockResolvedValue(null as never);
  // #documents — le détail candidat résout désormais l'identité et la session
  // réelle de l'attestation avant de divulguer le code ou les champs probants.
  db.userFindUnique.mockResolvedValue({ identityStatus: "VERIFIED" } as never);
  db.examSessionFindUnique.mockResolvedValue({
    id: "session-1",
    status: "GRADED",
    exam: { showResults: true, type: "OFFICIAL", formationId: "formation-1" },
  } as never);
  db.generateOfficialPdf.mockResolvedValue({
    pdfKey: "attestations/FSA-2026-M09-00001-abcde/v2.pdf",
    pdfHash: "b".repeat(64),
    pdfVersion: 2,
    pdfGeneratedAt: new Date("2026-09-20T01:00:00Z"),
  } as never);
});

describe("GET /api/attestations/[id]", () => {
  it("401 si ni utilisateur ni admin", async () => {
    deps.getCurrentUser.mockResolvedValue(null as never);
    deps.getAdminUser.mockResolvedValue(null as never);
    const res = await callGet();
    expect(res.status).toBe(401);
  });

  it("404 si attestation introuvable", async () => {
    deps.getAdminUser.mockResolvedValue({ id: "admin-1" } as never);
    db.attestationFindUnique.mockResolvedValue(null as never);
    const res = await callGet();
    expect(res.status).toBe(404);
  });

  it("401 si un simple utilisateur demande l'attestation d'un autre", async () => {
    deps.getCurrentUser.mockResolvedValue({ id: "user-9" } as never);
    const res = await callGet();
    expect(res.status).toBe(401);
  });

  it("200 pour le propriétaire dont l'attestation est validée", async () => {
    const res = await callGet();
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.id).toBe("att-1");
    expect(body.code).toBe("FSA-2026-M09-00001-abcde");
  });

  it("403 si la délibération n'est pas publiée", async () => {
    db.examSessionFindFirst.mockResolvedValue({
      exam: { showResults: false },
    } as never);
    const res = await callGet();
    expect(res.status).toBe(403);
  });

  it("ne divulgue rien quand l'attestation n'est pas encore émise (hors admin)", async () => {
    db.attestationFindUnique.mockResolvedValue(
      makeAttestation({ status: "PENDING" }) as never,
    );
    const res = await callGet();
    expect(res.status).toBe(403);
    expect((await res.json()).code).toBe("ATTESTATION_NOT_READY");
  });

  it("403 et aucun code si l'identité n'est pas vérifiée", async () => {
    db.userFindUnique.mockResolvedValue({ identityStatus: "PENDING" } as never);
    const res = await callGet();
    expect(res.status).toBe(403);
    const body = await res.json();
    expect(body.code).toBe("IDENTITY_NOT_VERIFIED");
    expect(JSON.stringify(body)).not.toContain("FSA-2026");
  });

  it("200 admin sans contrôle de propriété", async () => {
    deps.getCurrentUser.mockResolvedValue(null as never);
    deps.getAdminUser.mockResolvedValue({ id: "admin-1" } as never);
    const res = await callGet();
    expect(res.status).toBe(200);
    expect(db.examSessionFindFirst).not.toHaveBeenCalled();
  });

  it("500 si la lecture échoue", async () => {
    deps.getAdminUser.mockResolvedValue({ id: "admin-1" } as never);
    db.attestationFindUnique.mockRejectedValue(new Error("db down") as never);
    const res = await callGet();
    expect(res.status).toBe(500);
  });
});

describe("PATCH /api/attestations/[id]", () => {
  it("401 si non admin", async () => {
    const res = await callPatch({ status: "VALIDATED" });
    expect(res.status).toBe(401);
    expect(db.attestationUpdateMany).not.toHaveBeenCalled();
  });

  it("400 si le payload ne respecte pas le schéma", async () => {
    deps.getAdminUser.mockResolvedValue({ id: "admin-1" } as never);
    const res = await callPatch({ status: "NOPE" });
    expect(res.status).toBe(400);
    expect(db.attestationUpdateMany).not.toHaveBeenCalled();
  });

  it("400 si la date de fin précède la date de début", async () => {
    deps.getAdminUser.mockResolvedValue({ id: "admin-1" } as never);
    const res = await callPatch({
      startDate: "2026-02-01",
      endDate: "2026-01-01",
    });
    expect(res.status).toBe(400);
    expect(db.attestationUpdateMany).not.toHaveBeenCalled();
  });

  it("VALIDE : notifie le candidat et journalise l'audit", async () => {
    deps.getAdminUser.mockResolvedValue({
      id: "admin-1",
      name: "Admin",
    } as never);
    db.attestationFindUnique.mockResolvedValue(
      makeAttestation({ status: "PENDING" }) as never,
    );
    const res = await callPatch({ status: "VALIDATED" });
    expect(res.status).toBe(200);
    expect(deps.createNotification).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: "user-1",
        type: "ATTESTATION_VALIDATED",
      }),
    );
    expect(deps.createAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "ATTESTATION_VALIDATED",
        resourceId: "att-1",
      }),
    );
  });

  it("écrit via updateMany conditionnel (deletedAt + ancien sceau) et relit la ligne", async () => {
    deps.getAdminUser.mockResolvedValue({ id: "admin-1" } as never);
    db.attestationFindUnique.mockResolvedValue(
      makeAttestation({ status: "PENDING" }) as never,
    );
    const res = await callPatch({ status: "VALIDATED", fullName: "Alice DUPONT" });
    expect(res.status).toBe(200);

    expect(db.attestationFindUnique.mock.calls[0][0]).toEqual(
      expect.objectContaining({
        where: { id: "att-1", deletedAt: null },
        include: { formation: { select: { name: true } } },
      }),
    );
    const write = db.attestationUpdateMany.mock.calls[0][0] as {
      where: Record<string, unknown>;
      data: Record<string, unknown>;
    };
    expect(write.where).toEqual({
      id: "att-1",
      deletedAt: null,
      sealHash: "a".repeat(64),
    });
    expect(write.data).toMatchObject({
      fullName: "Alice DUPONT",
      sealVersion: 2,
      pdfUrl: null,
    });
    expect(write.data.sealHash).toMatch(/^[0-9a-f]{64}$/);
    expect(write.data.sealHash).not.toBe("a".repeat(64));
    // La réponse provient de la relecture après l'écriture conditionnelle.
    expect(db.attestationFindUnique).toHaveBeenCalledTimes(2);
    expect(db.attestationFindUnique).toHaveBeenLastCalledWith({ where: { id: "att-1" } });
  });

  it("409 si la garde de concurrence échoue (count 0) : aucun effet de bord", async () => {
    deps.getAdminUser.mockResolvedValue({ id: "admin-1" } as never);
    db.attestationUpdateMany.mockResolvedValue({ count: 0 } as never);
    const res = await callPatch({ status: "REJECTED" });
    expect(res.status).toBe(409);
    await expect(res.json()).resolves.toMatchObject({
      message: expect.stringContaining("modifiée simultanément"),
    });
    expect(deps.createNotification).not.toHaveBeenCalled();
    expect(deps.createAuditLog).not.toHaveBeenCalled();
    expect(db.attestationFindUnique).toHaveBeenCalledTimes(1);
  });

  it("400 si formation inconnue sans catégorie ni description (garde #319)", async () => {
    deps.getAdminUser.mockResolvedValue({ id: "admin-1" } as never);
    db.formationFindFirst.mockResolvedValue(null as never);
    db.formationFindMany.mockResolvedValue([] as never);
    const res = await callPatch({ formation: "Nouvelle Formation" });
    expect(res.status).toBe(400);
    await expect(res.json()).resolves.toMatchObject({
      message: expect.stringContaining("catégorie et description requises"),
    });
    expect(db.formationCreate).not.toHaveBeenCalled();
    expect(db.attestationUpdateMany).not.toHaveBeenCalled();
  });

  it("crée la formation si elle n'existe pas (avec catégorie + description) et rattache son id", async () => {
    deps.getAdminUser.mockResolvedValue({ id: "admin-1" } as never);
    db.formationFindFirst.mockResolvedValue(null as never);
    db.formationFindMany.mockResolvedValue([] as never);
    db.formationCreate.mockResolvedValue({ id: "formation-new" } as never);
    const res = await callPatch({
      formation: "Nouvelle Formation",
      category: "Tech",
      description: "Desc",
    });
    expect(res.status).toBe(200);
    expect(db.formationCreate).toHaveBeenCalledWith({
      data: { name: "Nouvelle Formation", category: "Tech", description: "Desc", skills: [] },
    });
    expect(db.attestationUpdateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "att-1", deletedAt: null, sealHash: "a".repeat(64) },
        data: expect.objectContaining({ formationId: "formation-new" }),
      }),
    );
  });

  it("500 si la mise à jour échoue", async () => {
    deps.getAdminUser.mockResolvedValue({ id: "admin-1" } as never);
    db.attestationUpdateMany.mockRejectedValue(new Error("db down") as never);
    const res = await callPatch({ status: "REJECTED" });
    expect(res.status).toBe(500);
  });

  // #322 — Une attestation CERTIFICATION ne peut être validée sans score,
  // mention ni heures ; une STAGE ne peut l'être sans heures.
  it("400 si validation d'une CERTIFICATION sans certificationScore", async () => {
    deps.getAdminUser.mockResolvedValue({ id: "admin-1" } as never);
    db.attestationFindUnique.mockResolvedValue(
      makeAttestation({ type: "CERTIFICATION", certificationScore: null, certificationMention: null, certificationHours: null }) as never,
    );
    const res = await callPatch({ status: "VALIDATED" });
    expect(res.status).toBe(400);
    expect(db.attestationUpdateMany).not.toHaveBeenCalled();
  });

  it("400 si validation d'une CERTIFICATION sans certificationMention", async () => {
    deps.getAdminUser.mockResolvedValue({ id: "admin-1" } as never);
    db.attestationFindUnique.mockResolvedValue(
      makeAttestation({ type: "CERTIFICATION", certificationScore: 80, certificationMention: null, certificationHours: 120 }) as never,
    );
    const res = await callPatch({ status: "VALIDATED" });
    expect(res.status).toBe(400);
    expect(db.attestationUpdateMany).not.toHaveBeenCalled();
  });

  it("400 si validation d'une CERTIFICATION sans certificationHours", async () => {
    deps.getAdminUser.mockResolvedValue({ id: "admin-1" } as never);
    db.attestationFindUnique.mockResolvedValue(
      makeAttestation({ type: "CERTIFICATION", certificationScore: 80, certificationMention: "BIEN", certificationHours: null }) as never,
    );
    const res = await callPatch({ status: "VALIDATED" });
    expect(res.status).toBe(400);
    expect(db.attestationUpdateMany).not.toHaveBeenCalled();
  });

  it("400 si validation d'une STAGE sans stageHours", async () => {
    deps.getAdminUser.mockResolvedValue({ id: "admin-1" } as never);
    db.attestationFindUnique.mockResolvedValue(
      makeAttestation({ type: "STAGE", stageHours: null }) as never,
    );
    const res = await callPatch({ status: "VALIDATED" });
    expect(res.status).toBe(400);
    expect(db.attestationUpdateMany).not.toHaveBeenCalled();
  });

  it("400 si certificationHoursExempted est fourni (champ non persisté)", async () => {
    deps.getAdminUser.mockResolvedValue({ id: "admin-1" } as never);
    const res = await callPatch({ certificationHoursExempted: 10 });
    expect(res.status).toBe(400);
    expect(db.attestationUpdateMany).not.toHaveBeenCalled();
  });

  it("200 si validation d'une CERTIFICATION avec tous les champs requis", async () => {
    deps.getAdminUser.mockResolvedValue({ id: "admin-1" } as never);
    db.attestationFindUnique.mockResolvedValue(
      makeAttestation({ type: "CERTIFICATION", certificationScore: 80, certificationMention: "BIEN", certificationHours: 120 }) as never,
    );
    const res = await callPatch({ status: "VALIDATED" });
    expect(res.status).toBe(200);
    expect(db.attestationUpdateMany).toHaveBeenCalled();
  });

  it("200 si validation d'une STAGE avec stageHours", async () => {
    deps.getAdminUser.mockResolvedValue({ id: "admin-1" } as never);
    db.attestationFindUnique.mockResolvedValue(
      makeAttestation({ type: "STAGE", stageHours: 120 }) as never,
    );
    const res = await callPatch({ status: "VALIDATED" });
    expect(res.status).toBe(200);
    expect(db.attestationUpdateMany).toHaveBeenCalled();
  });
});

describe("DELETE /api/attestations/[id]", () => {
  it("401 si non admin", async () => {
    const res = await callDelete();
    expect(res.status).toBe(401);
    expect(db.attestationDelete).not.toHaveBeenCalled();
  });

  it("supprime l'attestation logiquement et journalise l'audit", async () => {
    deps.getAdminUser.mockResolvedValue({
      id: "admin-1",
      name: "Admin",
    } as never);
    const res = await callDelete();
    expect(res.status).toBe(200);
    // Aucune suppression physique : la ligne est marquée, pas effacée.
    expect(db.attestationDelete).not.toHaveBeenCalled();
    expect(db.attestationUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "att-1" },
        data: expect.objectContaining({
          deletedById: "admin-1",
          deleteReason: "Erreur de saisie",
          deletedAt: expect.any(Date),
        }),
      }),
    );
    expect(deps.createAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({ action: "ATTESTATION_DELETED" }),
    );
  });

  it("500 si l'écriture logique échoue", async () => {
    deps.getAdminUser.mockResolvedValue({ id: "admin-1" } as never);
    db.attestationUpdate.mockRejectedValue(new Error("db down") as never);
    const res = await callDelete();
    expect(res.status).toBe(500);
  });
});

afterEach(() => {
  delete process.env.CERT_SEAL_SECRET;
});
