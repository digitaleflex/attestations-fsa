import { vi, describe, it, expect, beforeEach, afterEach } from "vitest";

const db = vi.hoisted(() => ({
  sessionFindUnique: vi.fn(),
  formationFindFirst: vi.fn(),
  attestationFindFirst: vi.fn(),
  attestationUpdate: vi.fn(),
  attestationCount: vi.fn(),
  attestationCreate: vi.fn(),
  createNotification: vi.fn(),
}));

// L'émission appelle `createNotification` (qui absorbe ses propres erreurs).
// On isole la couche notification pour prouver QUI déclenche la notification,
// sans dépendre du client Prisma réel.
vi.mock("@/lib/notifications", () => ({
  createNotification: db.createNotification,
}));

vi.mock("@/lib/attestations/pdf", () => ({
  generateOfficialPdf: vi.fn(async () => ({
    pdfKey: "attestations/FSA-2026-M09-00004-abcde/v1.pdf",
    pdfHash: "a".repeat(64),
    pdfVersion: 1,
    pdfGeneratedAt: new Date("2026-09-25T12:00:00Z"),
  })),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    $queryRaw: async () => [{ nextval: BigInt(1) }],
    user: { findUnique: async () => null },
    examSession: { findUnique: db.sessionFindUnique },
    formation: { findFirst: db.formationFindFirst },
    attestation: {
      findFirst: db.attestationFindFirst,
      update: db.attestationUpdate,
      count: db.attestationCount,
      create: db.attestationCreate,
    },
  },
}));

import { issueExamAttestation } from "../../../lib/attestations/issue";

function makeSession(overrides: Record<string, unknown> = {}) {
  return {
    id: "session-1",
    userId: "user-1",
    status: "GRADED",
    type: "OFFICIAL",
    finalScore: 80,
    internshipScore: 15,
    startedAt: new Date("2026-09-01T09:00:00Z"),
    submittedAt: new Date("2026-09-01T10:00:00Z"),
    exam: {
      id: "exam-1",
      formationId: "formation-1",
      formation: { name: "Pisciculture" },
      type: "OFFICIAL",
      passingScore: 65,
      internshipEnabled: true,
    },
    candidate: {
      id: "user-1",
      name: "Alice",
      birthDate: new Date("2000-01-01"),
      birthPlace: "Cotonou",
      identityStatus: "VERIFIED",
    },
    ...overrides,
  } as never;
}

beforeEach(() => {
  vi.clearAllMocks();
  process.env.CERT_SEAL_SECRET = "issue-test-secret-0123456789abcdef";
  db.attestationFindFirst.mockReset();
  db.attestationFindFirst.mockResolvedValue(null as never);
  db.attestationCount.mockResolvedValue(3 as never);
  db.attestationCreate.mockResolvedValue({ id: "att-1" } as never);
  db.attestationUpdate.mockResolvedValue({ id: "att-1" } as never);
  db.createNotification.mockResolvedValue({ id: "notif-1" } as never);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  process.env.CERT_SEAL_SECRET = "issue-test-secret-0123456789abcdef";
});

describe("issueExamAttestation (#133)", () => {
  it("session introuvable → erreur, rien créé", async () => {
    db.sessionFindUnique.mockResolvedValue(null as never);
    const res = await issueExamAttestation("session-1");
    expect(res.created).toBe(false);
    expect(res.error).toContain("Session non trouvée");
    expect(db.attestationCreate).not.toHaveBeenCalled();
  });

  it("refuse une session non soumise ou non GRADED", async () => {
    db.sessionFindUnique.mockResolvedValue(makeSession({ status: "IN_PROGRESS", submittedAt: null }));
    const res = await issueExamAttestation("session-1");
    expect(res.created).toBe(false);
    expect(res.error).toContain("GRADED");
    expect(db.attestationCreate).not.toHaveBeenCalled();
  });

  it("refuse une session MOCK", async () => {
    db.sessionFindUnique.mockResolvedValue(makeSession({
      type: "MOCK",
      exam: { id: "exam-1", formationId: "formation-1", formation: { name: "Pisciculture" }, type: "MOCK", passingScore: 65 },
    }));
    const res = await issueExamAttestation("session-1");
    expect(res.error).toContain("MOCK");
    expect(db.attestationCreate).not.toHaveBeenCalled();
  });

  it("aucune formation → erreur", async () => {
    db.sessionFindUnique.mockResolvedValue(
      makeSession({
        exam: { id: "exam-1", formationId: null, formation: null, type: "OFFICIAL", passingScore: 65 },
      }),
    );
    db.formationFindFirst.mockResolvedValue(null as never);
    const res = await issueExamAttestation("session-1");
    expect(res.created).toBe(false);
    expect(res.error).toContain("Aucune formation");
  });

  it("réussite + pas d'existante → crée avec code FSA-YYYY-MM-XXXXX-hash", async () => {
    db.sessionFindUnique.mockResolvedValue(makeSession());
    const res = await issueExamAttestation("session-1");
    expect(res.created).toBe(true);
    expect(res.code).toMatch(/^FSA-\d{4}-M\d{2}-\d{5}-[0-9a-f]{5}$/);
    expect(db.attestationCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          userId: "user-1",
          sessionId: "session-1",
          type: "CERTIFICATION",
          status: "VALIDATED",
          certificationScore: 80,
          stageScore: 15,
          certificationMention: "TRES_BIEN",
          pdfKey: expect.stringMatching(/^attestations\/FSA-.*\/v1\.pdf$/),
          pdfHash: expect.stringMatching(/^[a-f0-9]{64}$/),
          pdfVersion: 1,
          pdfGeneratedAt: expect.any(Date),
          sealVersion: 2,
        }),
      }),
    );
  });

  it("scelle l'attestation créée (sealHash + sealedAt) (#155)", async () => {
    db.sessionFindUnique.mockResolvedValue(makeSession());
    const res = await issueExamAttestation("session-1");
    expect(res.created).toBe(true);

    const createArgs = db.attestationCreate.mock.calls[0][0] as {
      data: { sealHash?: string; sealedAt?: Date };
    };
    expect(createArgs.data.sealHash).toMatch(/^[0-9a-f]{64}$/);
    expect(createArgs.data.sealedAt).toBeInstanceOf(Date);
  });

  it("bloque l'émission si la clé est absente", async () => {
    delete process.env.CERT_SEAL_SECRET;
    db.sessionFindUnique.mockResolvedValue(makeSession());
    const res = await issueExamAttestation("session-1");
    expect(res.created).toBe(false);
    expect(res.error).toContain("clé de scellement");
    expect(db.attestationCreate).not.toHaveBeenCalled();
  });

  it("échec + pas d'existante → rien à émettre", async () => {
    db.sessionFindUnique.mockResolvedValue(makeSession({ finalScore: 50 }));
    const res = await issueExamAttestation("session-1");
    expect(res.created).toBe(false);
    expect(db.attestationCreate).not.toHaveBeenCalled();
  });

  it("existante + réussite → mise à jour (idempotence, pas de doublon)", async () => {
    db.sessionFindUnique.mockResolvedValue(makeSession());
    db.attestationFindFirst.mockResolvedValue({
      id: "att-1",
      status: "VALIDATED",
    } as never);
    const res = await issueExamAttestation("session-1");
    expect(res.created).toBe(false);
    expect(res.updated).toBe(true);
    expect(db.attestationUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "att-1" },
        data: expect.objectContaining({
          certificationScore: 80,
          certificationMention: "TRES_BIEN",
          status: "VALIDATED",
        }),
      }),
    );
    expect(db.attestationCreate).not.toHaveBeenCalled();
    // Une simple mise à jour de score sur un document déjà VALIDATED n'est
    // pas une nouvelle mise à disposition : aucun e-mail de disponibilité.
    expect(db.createNotification).not.toHaveBeenCalled();
    expect(res.notified).toBe(false);
  });

  it("est idempotent : session et snapshot inchangés ne créent ni PDF ni update", async () => {
    db.sessionFindUnique.mockResolvedValue(makeSession());
    db.attestationFindFirst.mockResolvedValue({
      id: "att-1",
      code: "FSA-2026-M09-00001-abcde",
      status: "VALIDATED",
      certificationScore: 80,
      stageScore: 15,
      certificationMention: "TRES_BIEN",
    } as never);
    const res = await issueExamAttestation("session-1");
    expect(res).toEqual({
      created: false,
      code: "FSA-2026-M09-00001-abcde",
      reason: "ALREADY_VALID",
    });
    expect(db.attestationCreate).not.toHaveBeenCalled();
    expect(db.attestationUpdate).not.toHaveBeenCalled();
    expect(db.createNotification).not.toHaveBeenCalled();
  });

  // F3 — une réémission ne doit jamais réanimer un document déjà remis au
  // candidat ni une révocation : ni update, ni create, ni nouveau PDF.
  it("F3 — existante CLAIMED → aucun update, skipped", async () => {
    db.sessionFindUnique.mockResolvedValue(makeSession());
    db.attestationFindFirst.mockResolvedValue({
      id: "att-1",
      code: "FSA-2026-M09-00001-abcde",
      status: "CLAIMED",
    } as never);

    const res = await issueExamAttestation("session-1");

    expect(res).toMatchObject({
      created: false,
      skipped: true,
      code: "FSA-2026-M09-00001-abcde",
    });
    expect(res.error).toContain("récupérée ou révoquée");
    expect(db.attestationFindFirst).toHaveBeenCalledWith({
      where: { sessionId: "session-1", type: "CERTIFICATION", deletedAt: null },
    });
    expect(db.attestationUpdate).not.toHaveBeenCalled();
    expect(db.attestationCreate).not.toHaveBeenCalled();
  });

  it("F3 — existante REVOKED → aucun update, skipped", async () => {
    db.sessionFindUnique.mockResolvedValue(makeSession());
    db.attestationFindFirst.mockResolvedValue({
      id: "att-1",
      code: "FSA-2026-M09-00001-abcde",
      status: "REVOKED",
    } as never);

    const res = await issueExamAttestation("session-1");

    expect(res).toMatchObject({
      created: false,
      skipped: true,
      code: "FSA-2026-M09-00001-abcde",
    });
    expect(res.error).toContain("récupérée ou révoquée");
    expect(db.attestationUpdate).not.toHaveBeenCalled();
    expect(db.attestationCreate).not.toHaveBeenCalled();
  });

  // F4 — le `@@unique([sessionId])` interdit une nouvelle ligne : la voie
  // d'émission doit refuser explicitement plutôt que de réanimer la ligne
  // fantôme invisible du vérificateur.
  it("F4 — ligne supprimée (deletedAt) → ni update ni create", async () => {
    db.sessionFindUnique.mockResolvedValue(makeSession());
    db.attestationFindFirst
      .mockResolvedValueOnce(null as never)
      .mockResolvedValueOnce({ id: "att-1" } as never);

    const res = await issueExamAttestation("session-1");

    expect(res.created).toBe(false);
    expect(res.error).toContain("supprimée");
    expect(db.attestationFindFirst).toHaveBeenNthCalledWith(1, {
      where: { sessionId: "session-1", type: "CERTIFICATION", deletedAt: null },
    });
    expect(db.attestationFindFirst).toHaveBeenNthCalledWith(2, {
      where: { sessionId: "session-1", type: "CERTIFICATION", deletedAt: { not: null } },
      select: { id: true },
    });
    expect(db.attestationUpdate).not.toHaveBeenCalled();
    expect(db.attestationCreate).not.toHaveBeenCalled();
  });

  it("re-scelle une attestation mise à jour (#155)", async () => {
    db.sessionFindUnique.mockResolvedValue(makeSession());
    db.attestationFindFirst.mockResolvedValue({
      id: "att-1",
      status: "VALIDATED",
      code: "FSA-2026-M09-00001-abcde",
    } as never);

    await issueExamAttestation("session-1");

    const updateArgs = db.attestationUpdate.mock.calls[0][0] as {
      data: { sealHash?: string; sealedAt?: Date };
    };
    expect(updateArgs.data.sealHash).toMatch(/^[0-9a-f]{64}$/);
    expect(updateArgs.data.sealedAt).toBeInstanceOf(Date);
  });

  it("existante + re-correction à la baisse → révocation (REJECTED)", async () => {
    db.sessionFindUnique.mockResolvedValue(makeSession({ finalScore: 40 }));
    db.attestationFindFirst.mockResolvedValue({
      id: "att-1",
      status: "VALIDATED",
    } as never);
    const res = await issueExamAttestation("session-1");
    expect(res.created).toBe(false);
    expect(res.revoked).toBe(true);
    expect(db.attestationUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: "REJECTED" }),
      }),
    );
  });

  it("ne throw jamais (erreur interne → objet erreur)", async () => {
    db.sessionFindUnique.mockRejectedValue(new Error("DB down"));
    const res = await issueExamAttestation("session-1");
    expect(res.created).toBe(false);
    expect(res.error).toContain("DB down");
  });

  it("prod sans clé : bloque l'émission et journalise l'incident", async () => {
    vi.stubEnv("NODE_ENV", "production");
    delete process.env.CERT_SEAL_SECRET;
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    db.sessionFindUnique.mockResolvedValue(makeSession());

    const res = await issueExamAttestation("session-1");

    expect(res.created).toBe(false);
    expect(res.error).toContain("clé de scellement");
    expect(db.attestationCreate).not.toHaveBeenCalled();
    expect(errorSpy).toHaveBeenCalledWith(
      expect.stringContaining("scellement désactivé"),
    );
    expect(errorSpy).toHaveBeenCalledWith(
      expect.stringContaining("openssl rand -base64 48"),
    );
  });

  it("prod avec clé : scelle et reste silencieux (aucune régression) (#155)", async () => {
    vi.stubEnv("NODE_ENV", "production");
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    db.sessionFindUnique.mockResolvedValue(makeSession());

    const res = await issueExamAttestation("session-1");

    expect(res.created).toBe(true);
    const createArgs = db.attestationCreate.mock.calls[0][0] as {
      data: { sealHash?: string };
    };
    expect(createArgs.data.sealHash).toMatch(/^[0-9a-f]{64}$/);
    expect(errorSpy).not.toHaveBeenCalled();
  });

  describe("notification ATTESTATION_VALIDATED (vague 2 — 2.5)", () => {
    it("notifie le candidat à l'émission effective (création)", async () => {
      db.sessionFindUnique.mockResolvedValue(makeSession());

      const res = await issueExamAttestation("session-1");

      expect(res.created).toBe(true);
      expect(res.notified).toBe(true);
      expect(db.createNotification).toHaveBeenCalledTimes(1);
      expect(db.createNotification).toHaveBeenCalledWith({
        userId: "user-1",
        type: "ATTESTATION_VALIDATED",
        title: "Attestation disponible",
        message: "Votre attestation est disponible dans votre espace candidat.",
        link: "/attestations/att-1",
        // Le code FSA ne transite PAS par une notification : celle-ci reste
        // lisible avant la publication des résultats.
        metadata: { attestationId: "att-1" },
      });
    });

    it("notifie sur un passage effectif REJECTED → VALIDATED", async () => {
      db.sessionFindUnique.mockResolvedValue(makeSession());
      db.attestationFindFirst.mockResolvedValue({
        id: "att-1",
        code: "FSA-2026-M09-00001-abcde",
        status: "REJECTED",
      } as never);

      const res = await issueExamAttestation("session-1");

      expect(res).toMatchObject({ created: false, updated: true, notified: true });
      expect(db.createNotification).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: "user-1",
          type: "ATTESTATION_VALIDATED",
          link: "/attestations/att-1",
          metadata: { code: "FSA-2026-M09-00001-abcde" },
        }),
      );
    });

    it("ne notifie ni sur un no-op ni sur une révocation", async () => {
      db.sessionFindUnique.mockResolvedValue(makeSession({ finalScore: 40 }));
      db.attestationFindFirst.mockResolvedValue({
        id: "att-1",
        code: "FSA-2026-M09-00001-abcde",
        status: "VALIDATED",
        certificationScore: 40,
        stageScore: 15,
        certificationMention: "PASSABLE",
      } as never);

      const res = await issueExamAttestation("session-1");

      expect(res.revoked).toBe(true);
      expect(db.createNotification).not.toHaveBeenCalled();
    });

    it("une panne de notification n'invalide pas une attestation déjà scellée", async () => {
      db.sessionFindUnique.mockResolvedValue(makeSession());
      db.createNotification.mockResolvedValue(null as never);

      const res = await issueExamAttestation("session-1");

      expect(res.created).toBe(true);
      expect(res.notified).toBe(false);
      expect(db.attestationCreate).toHaveBeenCalledTimes(1);
    });
  });
});
