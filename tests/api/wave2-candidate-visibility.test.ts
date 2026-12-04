/**
 * Vague 2 (2.4 + 2.7) — visibilité uniforme des notes et des attestations
 * verrouillées sur toutes les routes candidat.
 *
 * `showResults=true` seul n'autorise plus la publication : la session doit
 * être corrigée. Une attestation `isLocked` ne laisse filtrer aucun champ
 * probant (score, mention, sceau, clé/hash PDF).
 */
import { vi, describe, it, expect, beforeEach } from "vitest";

const db = vi.hoisted(() => ({
  userFindUnique: vi.fn(),
  examFindMany: vi.fn(),
  enrollmentFindMany: vi.fn(),
  enrollmentFindUnique: vi.fn(),
  sessionFindMany: vi.fn(),
  sessionFindUnique: vi.fn(),
  attestationFindMany: vi.fn(),
  attestationFindFirst: vi.fn(),
  notificationFindMany: vi.fn(),
  notificationCount: vi.fn(),
  internshipFindMany: vi.fn(),
  queryRaw: vi.fn(),
}));

/** #475 : les agrégations du dashboard passent par $queryRaw. */
function sqlText(sql: unknown): string {
  const parts = (sql as { strings?: readonly string[] } | null)?.strings;
  return parts ? parts.join(" ") : String(sql);
}

vi.mock("@/lib/prisma", () => ({
  prisma: {
    user: { findUnique: db.userFindUnique },
    exam: { findMany: db.examFindMany },
    examEnrollment: {
      findMany: db.enrollmentFindMany,
      findUnique: db.enrollmentFindUnique,
    },
    examSession: {
      findMany: db.sessionFindMany,
      findUnique: db.sessionFindUnique,
    },
    attestation: {
      findMany: db.attestationFindMany,
      findFirst: db.attestationFindFirst,
    },
    notification: {
      findMany: db.notificationFindMany,
      count: db.notificationCount,
    },
    internshipRequest: { findMany: db.internshipFindMany },
    $queryRaw: db.queryRaw,
  },
}));

const deps = vi.hoisted(() => ({
  getCurrentUser: vi.fn(),
  applyRateLimitByUser: vi.fn(),
}));

vi.mock("@/lib/auth", () => ({ getCurrentUser: deps.getCurrentUser }));
vi.mock("@/lib/rate-limit", () => ({
  applyRateLimitByUser: deps.applyRateLimitByUser,
}));

import { GET as getResultDetail } from "../../app/api/user/results/[id]/route";
import { GET as getExams } from "../../app/api/user/exams/route";
import { GET as getDashboard } from "../../app/api/user/dashboard-data/route";
import { GET as getAttestations } from "../../app/api/user/attestations/route";

const PAST = new Date(Date.now() - 86_400_000);

function scoringExam(showResults: boolean) {
  return {
    id: "exam-1",
    title: "Blanc piscicole",
    name: "Blanc piscicole",
    description: "Énoncé",
    type: "OFFICIAL",
    status: "PUBLISHED",
    scheduledAt: PAST,
    opensOn: PAST,
    totalPoints: 20,
    part1Points: 20,
    part2Points: 0,
    part3Points: 0,
    part1Enabled: true,
    part2Enabled: false,
    part3Enabled: false,
    part1Questions: 1,
    part2Questions: 0,
    passingScore: 65,
    showResults,
    duration: 2400,
    formationId: "formation-1",
  };
}

/** Session en délibération : showResults=true ne doit rien publier. */
function pendingSession(showResults = true) {
  return {
    id: "session-1",
    examId: "exam-1",
    userId: "user-1",
    status: "PENDING_REVIEW",
    score: 15,
    scorePart1: 15,
    scorePart2: null,
    scorePart3: null,
    totalScore: 15,
    finalScore: 100,
    observations: "Copie relue — confidentiel",
    submittedAt: PAST,
    gradedAt: null,
    answers: {
      _customBareme: { version: 1, totalMax: 20, parts: [] },
      _partScores: { "1": 15 },
    },
    exam: scoringExam(showResults),
  };
}

function lockedAttestation() {
  return {
    id: "att-1",
    code: "FSA-2026-M09-00001-abcde",
    formationId: "formation-1",
    status: "VALIDATED",
    type: "CERTIFICATION",
    fullName: "Alice Candidat",
    certificationScore: 82,
    certificationMention: "TRES_BIEN",
    certificationObservations: "Observation privée",
    stageScore: 12,
    stageHours: 30,
    stageObservations: "Stage privé",
    sealHash: "b".repeat(64),
    pdfKey: "attestations/secret/v1.pdf",
    pdfHash: "c".repeat(64),
    pdfVersion: 1,
    formation: { id: "formation-1", name: "Pisciculture", category: "TECHNIQUE" },
    birthDate: new Date("2000-01-01"),
    issuedAt: PAST,
    startDate: PAST,
    endDate: PAST,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  deps.getCurrentUser.mockResolvedValue({ id: "user-1", name: "Alice" } as never);
  deps.applyRateLimitByUser.mockResolvedValue({ allowed: true } as never);
  db.userFindUnique.mockResolvedValue({ id: "user-1", identityStatus: "VERIFIED" } as never);
  db.examFindMany.mockResolvedValue([] as never);
  db.enrollmentFindMany.mockResolvedValue([] as never);
  db.enrollmentFindUnique.mockResolvedValue(null as never);
  db.sessionFindMany.mockResolvedValue([] as never);
  db.sessionFindUnique.mockResolvedValue(null as never);
  db.attestationFindMany.mockResolvedValue([] as never);
  db.attestationFindFirst.mockResolvedValue(null as never);
  db.notificationFindMany.mockResolvedValue([] as never);
  db.notificationCount.mockResolvedValue(0 as never);
  db.internshipFindMany.mockResolvedValue([] as never);
  db.queryRaw.mockImplementation(async (sql: unknown) => {
    const text = sqlText(sql);
    if (text.includes('"totalExams"')) {
      return [{
        totalExams: 0,
        totalMockExams: 0,
        examsPassed: 0,
        mockExamsPassed: 0,
        averageRaw: 0,
      }] as never;
    }
    return [] as never;
  });
});

describe("PENDING_REVIEW + showResults=true → aucune note (vague 2 — 2.4)", () => {
  it("sur /api/user/results/[id] : scores, réussite et observations tous masqués", async () => {
    db.sessionFindUnique.mockResolvedValue(pendingSession() as never);

    const res = await getResultDetail(
      new Request("http://localhost/api/user/results/session-1") as never,
      { params: Promise.resolve({ id: "session-1" }) },
    );
    expect(res.status).toBe(200);
    const body = await res.json();

    for (const key of [
      "score",
      "scorePart1",
      "scorePart2",
      "scorePart3",
      "totalScore",
      "finalScore",
      "scorePercent",
      "passed",
      "internshipScore",
      "observations",
    ]) {
      expect(body[key], key).toBeNull();
    }
    expect(body.partScores).toEqual([]);
    expect(body.answers).toEqual({
      _customBareme: { version: 1, totalMax: 20, parts: [] },
    });
    // Whitelist : aucun champ interne de la session ni de l'examen.
    for (const key of ["userId", "gradedBy", "archivedById", "archiveReason", "expiresAt"]) {
      expect(body, key).not.toHaveProperty(key);
    }
    expect(body.exam).not.toHaveProperty("showResults");
    expect(body.exam).not.toHaveProperty("parts");
  });

  it("sur /api/user/exams : statut conservé, note/pourcentage/réussite nuls", async () => {
    db.sessionFindMany.mockResolvedValue([pendingSession()] as never);

    const res = await getExams(new Request("http://localhost/api/user/exams"));
    expect(res.status).toBe(200);
    const body = await res.json();
    const exam = body.exams.find((e: { id: string }) => e.id === "exam-1");
    expect(exam).toMatchObject({
      status: "SUBMITTED",
      score: null,
      finalScore: null,
      passed: null,
      maxScore: 20,
      locked: false,
    });
    expect(exam.opensAt).not.toBeNull();
  });

  it("sur /dashboard-data : le code FSA n'est renvoyé que masqué", async () => {
    stubDashboard({});

    const res = await getDashboard(new Request("http://localhost/api/user/dashboard-data"));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.profile.fsaCode).toBeUndefined();
    expect(body.profile.hasFsaCode).toBe(true);
    expect(body.profile.fsaCodeMasked).toBe("•••••-TEST");
  });

  it("sur /dashboard-data : aucune note ni réussite, et stats exclues", async () => {
    stubDashboard({ sessions: [pendingSession()] });

    const res = await getDashboard(new Request("http://localhost/api/user/dashboard-data"));
    expect(res.status).toBe(200);
    const body = await res.json();
    const exam = body.exams.exams.find((e: { id: string }) => e.id === "exam-1");
    expect(exam).toMatchObject({
      status: "SUBMITTED",
      score: null,
      finalScore: null,
      passed: null,
      resultsHidden: true,
    });
    expect(body.statistics.overview.totalExams).toBe(0);
    expect(body.statistics.overview.examsPassed).toBe(0);
  });
});

describe("attestation verrouillée → aucun champ probant (vague 2 — 2.4)", () => {
  it("sur /api/user/attestations : code masqué et zéro champ probant", async () => {
    db.attestationFindMany.mockResolvedValue([lockedAttestation()] as never);
    db.sessionFindMany.mockResolvedValue([
      {
        id: "session-1",
        exam: { formationId: "formation-1", showResults: false },
      },
    ] as never);

    const res = await getAttestations(
      new Request("http://localhost/api/user/attestations"),
    );
    expect(res.status).toBe(200);
    const att = (await res.json()).attestations[0];
    expect(att).toMatchObject({ id: "att-1", status: "VALIDATED", isLocked: true });
    expect(att.code).toBe("••••-••••-••••");
    for (const key of [
      "certificationScore",
      "certificationMention",
      "certificationObservations",
      "stageScore",
      "stageHours",
      "stageObservations",
      "sealHash",
      "pdfKey",
      "pdfHash",
      "pdfVersion",
    ]) {
      expect(att, key).not.toHaveProperty(key);
    }
    expect(JSON.stringify(att)).not.toContain("FSA-2026-M09-00001-abcde");
    expect(JSON.stringify(att)).not.toContain("b".repeat(64));
  });

  it("sur /dashboard-data : mêmes garanties et document non délivrable", async () => {
    stubDashboard({
      attestations: [lockedAttestation()],
      attSessions: [
        {
          id: "session-1",
          exam: { formationId: "formation-1", showResults: false },
        },
      ],
    });

    const res = await getDashboard(new Request("http://localhost/api/user/dashboard-data"));
    expect(res.status).toBe(200);
    const body = await res.json();
    const att = body.attestations.attestations[0];
    expect(att).toMatchObject({ id: "att-1", status: "VALIDATED", isLocked: true });
    expect(att.code).toBe("••••-••••-••••");
    for (const key of [
      "certificationScore",
      "certificationMention",
      "certificationObservations",
      "stageScore",
      "stageHours",
      "stageObservations",
      "sealHash",
      "pdfKey",
      "pdfHash",
      "pdfVersion",
    ]) {
      expect(att, key).not.toHaveProperty(key);
    }
    expect(body.attestations.stats).toMatchObject({ validated: 0, pending: 1 });
    expect(body.statistics.overview.totalAttestations).toBe(0);
  });

  it("un document déverrouillé garde ses champs d'affichage (non-régression)", async () => {
    db.attestationFindMany.mockResolvedValue([lockedAttestation()] as never);
    db.sessionFindMany.mockResolvedValue([
      {
        id: "session-1",
        status: "GRADED",
        exam: { formationId: "formation-1", showResults: true, type: "OFFICIAL" },
      },
    ] as never);

    const res = await getAttestations(
      new Request("http://localhost/api/user/attestations"),
    );
    const att = (await res.json()).attestations[0];
    expect(att.isLocked).toBe(false);
    expect(att.code).toBe("FSA-2026-M09-00001-abcde");
    expect(att.certificationScore).toBe(82);
    expect(att.certificationMention).toBe("TRES_BIEN");
    // Les champs de preuve restent hors whitelist même déverrouillé.
    for (const key of ["sealHash", "pdfKey", "pdfHash", "pdfVersion"]) {
      expect(att, key).not.toHaveProperty(key);
    }
  });
});

/** Monte les 8 lectures parallèles de /dashboard-data. */
function stubDashboard({
  sessions = [],
  attestations = [],
  attSessions = [],
}: {
  sessions?: Record<string, unknown>[];
  attestations?: Record<string, unknown>[];
  attSessions?: Record<string, unknown>[];
}) {
  db.userFindUnique.mockResolvedValue({
    id: "user-1",
    name: "Alice",
    email: "alice@example.test",
    birthDate: null,
    birthPlace: null,
    phone: null,
    address: null,
    role: "USER",
    gender: null,
    emailVerified: true,
    fsaCode: "FSA-TEST",
    createdAt: PAST,
    examId: null,
    formationId: null,
    formation: null,
    identityStatus: "VERIFIED",
    identityRejectReason: null,
    identitySubmittedAt: null,
    reclamations: [],
  } as never);
  db.attestationFindMany.mockResolvedValue(attestations as never);
  // #475 : une seule lecture d'historique, sans `answers` ; le
  // verrouillage des attestations passe par une agrégation SQL.
  db.sessionFindMany.mockResolvedValue(sessions as never);
  db.queryRaw.mockImplementation(async (sql: unknown) => {
    const text = sqlText(sql);
    if (text.includes('"totalExams"')) {
      return [{
        totalExams: 0,
        totalMockExams: 0,
        examsPassed: 0,
        mockExamsPassed: 0,
        averageRaw: 0,
      }] as never;
    }
    if (text.includes("DISTINCT ON")) {
      return attSessions.map(s => ({
        formationId: (s.exam as { formationId?: string } | undefined)?.formationId,
        showResults: (s.exam as { showResults?: boolean } | undefined)?.showResults,
      })) as never;
    }
    return [] as never;
  });
  db.examFindMany.mockResolvedValue([] as never);
  db.enrollmentFindMany.mockResolvedValue([] as never);
}
