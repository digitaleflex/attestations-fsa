import { vi, describe, it, expect, beforeEach, afterEach } from "vitest";

const db = vi.hoisted(() => ({
  formationFindFirst: vi.fn(),
  formationFindMany: vi.fn(),
  formationCreate: vi.fn(),
  attestationCount: vi.fn(),
  attestationCreate: vi.fn(),
  attestationFindMany: vi.fn(),
  userFindUnique: vi.fn(),
  auditLogCreate: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    $queryRaw: async () => [{ nextval: BigInt(1) }],
    user: { findUnique: db.userFindUnique },
    formation: { findFirst: db.formationFindFirst, findMany: db.formationFindMany, create: db.formationCreate },
    attestation: {
      count: db.attestationCount,
      create: db.attestationCreate,
      findMany: db.attestationFindMany,
    },
    auditLog: { create: db.auditLogCreate },
  },
}));

const deps = vi.hoisted(() => ({
  getAdminUser: vi.fn(),
}));

vi.mock("@/lib/auth", () => ({ getAdminUser: deps.getAdminUser }));

import { POST } from "../../app/api/attestations/route";

function callPost(body: unknown) {
  const request = new Request("http://localhost/api/attestations", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  return POST(request);
}

const CERT_BODY = {
  fullName: "Alice Doe",
  birthDate: "2000-01-01",
  birthPlace: "Cotonou",
  formation: "Pisciculture",
  startDate: "2026-01-01",
  endDate: "2026-06-01",
  location: "Cotonou",
  instructor: "M. X",
  issuingCompany: "FSA",
  type: "CERTIFICATION",
  certificationScore: 88,
  certificationMention: "TRES_BIEN",
  certificationHours: 120,
};

beforeEach(() => {
  vi.clearAllMocks();
  deps.getAdminUser.mockResolvedValue({ id: "admin-1" } as never);
  db.formationFindFirst.mockResolvedValue({
    id: "formation-1",
    name: "Pisciculture",
  } as never);
  db.attestationCount.mockResolvedValue(0);
  db.attestationFindMany.mockResolvedValue([] as never);
  db.userFindUnique.mockResolvedValue(null as never);
  db.attestationCreate.mockResolvedValue({
    id: "att-1",
    code: "FSA-2026-M09-00001-abcde",
  } as never);
});

afterEach(() => {
  delete process.env.CERT_SEAL_SECRET;
});

describe("POST /api/attestations — scellement #155 (correctif B)", () => {
  it("401 si non admin", async () => {
    deps.getAdminUser.mockResolvedValue(null as never);
    const res = await callPost(CERT_BODY);
    expect(res.status).toBe(401);
    expect(db.attestationCreate).not.toHaveBeenCalled();
  });

  it("refuse une CERTIFICATION sans session d'examen officielle", async () => {
    process.env.CERT_SEAL_SECRET = "attestations-test-secret-0123456789abcdef";
    const res = await callPost(CERT_BODY);
    expect(res.status).toBe(422);
    expect(db.attestationCreate).not.toHaveBeenCalled();
  });

  it("scelle une attestation STAGE (sealHash conforme) quand clé configurée", async () => {
    process.env.CERT_SEAL_SECRET = "attestations-test-secret-0123456789abcdef";
    const res = await callPost({
      ...CERT_BODY,
      type: "STAGE",
      stageScore: 15,
      stageHours: 120,
      certificationScore: undefined,
      certificationMention: undefined,
    });
    expect(res.status).toBe(201);

    const createArgs = db.attestationCreate.mock.calls[0][0] as {
      data: { sealHash?: string; sealedAt?: Date; type?: string };
    };
    expect(createArgs.data.type).toBe("STAGE");
    expect(createArgs.data.sealHash).toMatch(/^[0-9a-f]{64}$/);
    expect(createArgs.data.sealedAt).toBeInstanceOf(Date);
  });

  // #288 — l'ancien comportement « pas de clé => attestation créée non
  // scellée, sans erreur » était un trou de preuve. L'émission est désormais
  // refusée en dur, AVANT toute écriture.
  it("refuse l'émission sans clé de scellement (aucune ligne non scellée) (#288)", async () => {
    delete process.env.CERT_SEAL_SECRET;
    const res = await callPost({ ...CERT_BODY, type: "STAGE", stageHours: 120 });
    expect(res.status).toBe(503);
    await expect(res.json()).resolves.toMatchObject({
      message: expect.stringContaining("clé de scellement indisponible"),
    });
    expect(db.attestationCreate).not.toHaveBeenCalled();
  });
});

// #319 — Une formation inconnue ne peut plus être créée vide.
describe("POST /api/attestations — formation #319", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    deps.getAdminUser.mockResolvedValue({ id: "admin-1" } as never);
    db.formationFindFirst.mockResolvedValue(null as never);
    db.formationFindMany.mockResolvedValue([] as never);
    db.attestationCount.mockResolvedValue(0);
    db.attestationFindMany.mockResolvedValue([] as never);
    db.userFindUnique.mockResolvedValue(null as never);
    db.attestationCreate.mockResolvedValue({
      id: "att-1",
      code: "FSA-2026-M09-00001-abcde",
    } as never);
    db.auditLogCreate.mockResolvedValue(undefined as never);
  });

  afterEach(() => {
    delete process.env.CERT_SEAL_SECRET;
  });

  it("400 si formation inconnue sans catégorie ni description", async () => {
    process.env.CERT_SEAL_SECRET = "attestations-test-secret-0123456789abcdef";
    const res = await callPost({ ...CERT_BODY, type: "STAGE", stageHours: 120, formation: "Inconnue" });
    expect(res.status).toBe(400);
    expect(db.formationCreate).not.toHaveBeenCalled();
    expect(db.attestationCreate).not.toHaveBeenCalled();
  });

  it("400 si formation inconnue avec catégorie mais sans description", async () => {
    process.env.CERT_SEAL_SECRET = "attestations-test-secret-0123456789abcdef";
    const res = await callPost({ ...CERT_BODY, type: "STAGE", stageHours: 120, formation: "Inconnue", category: "Tech" });
    expect(res.status).toBe(400);
    expect(db.formationCreate).not.toHaveBeenCalled();
  });

  it("crée la formation avec catégorie + description et journalise", async () => {
    process.env.CERT_SEAL_SECRET = "attestations-test-secret-0123456789abcdef";
    db.formationCreate.mockResolvedValue({ id: "formation-new", name: "Inconnue" } as never);
    const res = await callPost({
      ...CERT_BODY,
      type: "STAGE",
      stageHours: 120,
      formation: "Inconnue",
      category: "Tech",
      description: "Formation technique",
    });
    expect(res.status).toBe(201);
    expect(db.formationCreate).toHaveBeenCalledWith({
      data: {
        name: "Inconnue",
        category: "Tech",
        description: "Formation technique",
        skills: [],
      },
    });
    expect(db.auditLogCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          action: "RESOURCE_CREATED",
          resource: "FORMATION",
        }),
      }),
    );
  });

  it("déduplique une formation existante (normalisation accents/casse)", async () => {
    process.env.CERT_SEAL_SECRET = "attestations-test-secret-0123456789abcdef";
    db.formationFindMany.mockResolvedValue([
      { id: "formation-1", name: "Pisciculture" },
    ] as never);
    const res = await callPost({
      ...CERT_BODY,
      type: "STAGE",
      stageHours: 120,
      formation: "  PISCICULTURE  ",
    });
    expect(res.status).toBe(201);
    expect(db.formationCreate).not.toHaveBeenCalled();
    expect(db.attestationCreate).toHaveBeenCalled();
  });
});

// Anti-doublons : voie d'émission unique (`lib/attestations/emit.ts`).
describe("POST /api/attestations — anti-doublons", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    deps.getAdminUser.mockResolvedValue({ id: "admin-1" } as never);
    db.formationFindFirst.mockResolvedValue({
      id: "formation-1",
      name: "Pisciculture",
    } as never);
    db.formationFindMany.mockResolvedValue([] as never);
    db.userFindUnique.mockResolvedValue(null as never);
    db.auditLogCreate.mockResolvedValue(undefined as never);
    db.attestationCreate.mockResolvedValue({
      id: "att-1",
      code: "FSA-2026-M09-00002-abcde",
    } as never);
    process.env.CERT_SEAL_SECRET = "attestations-test-secret-0123456789abcdef";
  });

  afterEach(() => {
    delete process.env.CERT_SEAL_SECRET;
  });

  const STAGE_BODY = {
    ...CERT_BODY,
    type: "STAGE",
    stageHours: 120,
    certificationScore: undefined,
    certificationMention: undefined,
  };

  it("409 + code existant quand un document opposable existe déjà", async () => {
    db.attestationFindMany.mockResolvedValue([
      {
        id: "att-old",
        code: "FSA-2026-M09-00001-xxxxx",
        status: "VALIDATED",
        fullName: "Alice Doe",
        birthDate: new Date("2000-01-01T00:00:00Z"),
        birthPlace: "Cotonou",
      },
    ] as never);
    const res = await callPost(STAGE_BODY);
    expect(res.status).toBe(409);
    await expect(res.json()).resolves.toMatchObject({
      code: "ATTESTATION_DUPLICATE",
      duplicateCode: "FSA-2026-M09-00001-xxxxx",
    });
    expect(db.attestationCreate).not.toHaveBeenCalled();
  });

  it("ne bloque pas sur un doublon révoqué (document non opposable)", async () => {
    db.attestationFindMany.mockResolvedValue([] as never);
    const res = await callPost(STAGE_BODY);
    expect(res.status).toBe(201);
    expect(db.attestationCreate).toHaveBeenCalled();
  });

  it("201 en réémission forcée avec motif, 400 sans motif suffisant", async () => {
    db.attestationFindMany.mockResolvedValue([
      {
        id: "att-old",
        code: "FSA-2026-M09-00001-xxxxx",
        status: "CLAIMED",
        fullName: "alice doe",
        birthDate: new Date("2000-01-01T00:00:00Z"),
        birthPlace: "  COTONOU ",
      },
    ] as never);
    const forcedWithoutReason = await callPost({ ...STAGE_BODY, forceDuplicate: true });
    expect(forcedWithoutReason.status).toBe(400);
    const forced = await callPost({
      ...STAGE_BODY,
      forceDuplicate: true,
      duplicateReason: "Réédition après perte justifiée",
    });
    expect(forced.status).toBe(201);
    expect(db.attestationCreate).toHaveBeenCalled();
  });
});
