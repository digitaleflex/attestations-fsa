/**
 * Intégration fonctionnelle du cycle complet #482, SANS base ni Redis partagés.
 *
 * Les routes réelles sont appelées (NextResponse + zod + helpers canoniques) ;
 * seules les frontières I/O (Prisma, auth, quota, audit, e-mail, attestation,
 * brouillon Redis) sont simulées par des mocks en mémoire. Le brouillon est
 * implémenté par le VRAI `isValidExamDraft` du dépôt.
 *
 * Ce fichier prouve le contrat API ; la preuve navigateur complète est dans
 * `e2e/questions-ouvertes-correction-manuelle.e2e.ts` (à exécuter environnement
 * E2E dédié, non lancé ici).
 */
import { vi, describe, it, expect, beforeEach } from "vitest";
import { makeRequest } from "../helpers/request";
import {
  FULL_MANUAL_SCORES,
  LONG_ANSWER,
  QA_ADMIN,
  QA_CANDIDATE,
  QA_EXAM,
  SHORT_ANSWER,
  makeFullAnswers,
  makeOpenExamParts,
  makeOpenExamRow,
} from "../helpers/open-manual-fixtures";

const ctx = vi.hoisted(() => ({
  state: {
    exam: null as any,
    enrollment: null as any,
    session: null as any,
    drafts: new Map<string, unknown>(),
  },
  examFindUnique: vi.fn(),
  examCreate: vi.fn(),
  examUpdate: vi.fn(),
  examFindMany: vi.fn(),
  partFindMany: vi.fn(),
  partFindFirst: vi.fn(),
  enrollmentFindUnique: vi.fn(),
  sessionFindFirst: vi.fn(),
  sessionFindUnique: vi.fn(),
  sessionFindMany: vi.fn(),
  sessionUpdateMany: vi.fn(),
  sessionUpsert: vi.fn(),
  userFindUnique: vi.fn(),
  attestationFindFirst: vi.fn(),
  getCurrentUser: vi.fn(),
  getAdminUser: vi.fn(),
  createAuditLog: vi.fn(),
  createNotification: vi.fn(),
  notifyAllAdmins: vi.fn(),
  sendExamResults: vi.fn(),
  issueExamAttestation: vi.fn(),
  saveDraftFailure: false,
}));

vi.mock("@/lib/prisma", () => {
  // #474 — la soumission est atomique : le mock doit exposer $transaction.
  const prismaMock: any = {
    exam: {
      findUnique: ctx.examFindUnique,
      create: ctx.examCreate,
      update: ctx.examUpdate,
      findMany: ctx.examFindMany,
    },
    examPart: { findMany: ctx.partFindMany, findFirst: ctx.partFindFirst },
    examEnrollment: { findUnique: ctx.enrollmentFindUnique },
    examSession: {
      findFirst: ctx.sessionFindFirst,
      findUnique: ctx.sessionFindUnique,
      findMany: ctx.sessionFindMany,
      updateMany: ctx.sessionUpdateMany,
      upsert: ctx.sessionUpsert,
    },
    user: { findUnique: ctx.userFindUnique },
    attestation: { findFirst: ctx.attestationFindFirst },
    // Lectures ciblées (#489) : extractions JSONB rejouées sur la session
    // en mémoire, pas de colonne `answers` transférée.
    $queryRaw: vi.fn(async (sql: unknown) => {
      const text = String(
        (sql as { strings?: string[] })?.strings?.join(" ") ?? sql,
      );
      const answers = (ctx.state.session?.answers ?? {}) as Record<string, unknown>;
      if (text.includes("_customBareme")) {
        const bareme = answers._customBareme;
        return bareme && typeof bareme === "object"
          ? [{ id: ctx.state.session.id, bareme }]
          : [];
      }
      if (text.includes("_partScores")) {
        const partScores = answers._partScores;
        return partScores && typeof partScores === "object"
          ? [{ id: ctx.state.session.id, partScores }]
          : [];
      }
      return [{}];
    }),
  };
  prismaMock.$transaction = vi.fn(async (fn: (tx: any) => unknown) =>
    fn(prismaMock),
  );
  return { prisma: prismaMock };
});

vi.mock("@/lib/auth", () => ({
  getCurrentUser: ctx.getCurrentUser,
  getAdminUser: ctx.getAdminUser,
  isAdminAuthenticated: vi.fn(),
}));
vi.mock("@/lib/rate-limit", () => ({
  applyRateLimit: vi.fn(async () => ({ allowed: true, response: null })),
  applyRateLimitByUser: vi.fn(async () => ({ allowed: true, response: null })),
}));
vi.mock("@/lib/audit", () => ({ createAuditLog: ctx.createAuditLog }));
vi.mock("@/lib/notifications", () => ({
  createNotification: ctx.createNotification,
  notifyAllAdmins: ctx.notifyAllAdmins,
}));
vi.mock("@/lib/email", () => ({
  emailService: { sendExamResults: ctx.sendExamResults },
}));
vi.mock("@/lib/attestations/issue", () => ({
  issueExamAttestation: ctx.issueExamAttestation,
}));

// Le stockage Redis est remplacé par une Map, MAIS la validation du brouillon
// reste celle de production (`isValidExamDraft`), pas une réimplémentation.
vi.mock("@/lib/exam-draft", async () => {
  const actual = await vi.importActual<typeof import("@/lib/exam-draft")>(
    "@/lib/exam-draft",
  );
  return {
    ...actual,
    saveDraft: async (_examId: string, _userId: string, draft: unknown) => {
      if (!actual.isValidExamDraft(draft) || ctx.saveDraftFailure) return false;
      ctx.state.drafts.set(`${_examId}:${_userId}`, JSON.parse(JSON.stringify(draft)));
      return true;
    },
    loadDraft: async (examId: string, userId: string) => {
      const raw = ctx.state.drafts.get(`${examId}:${userId}`);
      return raw ? JSON.parse(JSON.stringify(raw)) : null;
    },
    loadDraftWithStatus: async (examId: string, userId: string) => {
      const raw = ctx.state.drafts.get(`${examId}:${userId}`);
      return {
        draft: raw ? JSON.parse(JSON.stringify(raw)) : null,
        available: true,
      };
    },
    deleteDraft: async (examId: string, userId: string) =>
      ctx.state.drafts.delete(`${examId}:${userId}`),
  };
});

import { POST as createExam } from "../../app/api/exams/route";
import { GET as getExam } from "../../app/api/exams/[id]/route";
import { POST as startExam } from "../../app/api/exams/[id]/start/route";
import { POST as saveDraft, GET as loadDraft } from "../../app/api/exams/[id]/draft/route";
import { POST as submitExam } from "../../app/api/exams/[id]/submit/route";
import { GET as getAdminSubmission } from "../../app/api/admin/submissions/[id]/route";
import { POST as correctSubmission } from "../../app/api/admin/submissions/[id]/correct/route";
import { GET as getResults } from "../../app/api/user/results/route";
import { GET as getResultDetail } from "../../app/api/user/results/[id]/route";

// ── Projection fidèle des `select`/`include` Prisma ──────────────────────────
// Les routes candidat comptent sur un `select` explicite pour ne pas exposer
// les corrigés types. Le mock doit donc appliquer ce `select`, sinon le test
// produirait des faux positifs/négatifs de fuite.
function projectSelect(value: unknown, select: Record<string, any>): unknown {
  if (value === null || value === undefined) return value;
  if (Array.isArray(value)) return value.map((entry) => projectSelect(entry, select));
  const row = value as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const [key, spec] of Object.entries(select)) {
    if (spec === true) out[key] = row[key] ?? null;
    else if (spec && typeof spec === "object") {
      const nested = spec as Record<string, unknown>;
      if (nested.select) out[key] = projectSelect(row[key], nested.select as Record<string, any>);
      else if (nested.include) out[key] = projectInclude(row[key], nested.include as Record<string, any>);
    }
  }
  return out;
}

function projectInclude(value: unknown, include: Record<string, any>): unknown {
  if (value === null || value === undefined) return value;
  if (Array.isArray(value)) return value.map((entry) => projectInclude(entry, include));
  const row = value as Record<string, unknown>;
  const out: Record<string, unknown> = { ...row };
  for (const [key, spec] of Object.entries(include)) {
    if (spec === true) out[key] = row[key] ?? null;
    else if (spec && typeof spec === "object") {
      const nested = spec as Record<string, unknown>;
      if (nested.select) out[key] = projectSelect(row[key], nested.select as Record<string, any>);
      else if (nested.include) out[key] = projectInclude(row[key], nested.include as Record<string, any>);
    }
  }
  return out;
}

function sessionWithRelations() {
  return { ...ctx.state.session, exam: ctx.state.exam, candidate: QA_CANDIDATE };
}

function asCandidate() {
  ctx.getCurrentUser.mockResolvedValue(QA_CANDIDATE);
  ctx.getAdminUser.mockResolvedValue(null);
}

function asAdmin() {
  ctx.getCurrentUser.mockResolvedValue(QA_CANDIDATE);
  ctx.getAdminUser.mockResolvedValue(QA_ADMIN);
}

const params = () => ({ params: Promise.resolve({ id: QA_EXAM.id }) });
const submissionParams = () => ({
  params: Promise.resolve({ id: "session-qa-open-manual" }),
});

async function startSession() {
  asCandidate();
  const response = await startExam(makeRequest(undefined), params());
  expect(response.status).toBe(201);
  return response;
}

async function submitCopy(answers: Record<string, string> = makeFullAnswers()) {
  asCandidate();
  const response = await submitExam(makeRequest({ answers }), params());
  return response;
}

beforeEach(() => {
  vi.clearAllMocks();
  ctx.state.exam = makeOpenExamRow();
  ctx.state.enrollment = { id: "enr-qa-open-manual", status: "ACTIVE" };
  ctx.state.session = null;
  ctx.state.drafts.clear();
  ctx.saveDraftFailure = false;

  asCandidate();
  ctx.createAuditLog.mockResolvedValue(undefined);
  ctx.createNotification.mockResolvedValue(undefined);
  ctx.notifyAllAdmins.mockResolvedValue(undefined);
  ctx.sendExamResults.mockResolvedValue(undefined);
  ctx.issueExamAttestation.mockResolvedValue({ created: true });
  ctx.userFindUnique.mockResolvedValue({ examId: null, identityStatus: "VERIFIED" });
  ctx.attestationFindFirst.mockResolvedValue(null);
  ctx.enrollmentFindUnique.mockImplementation(async () => ctx.state.enrollment);
  ctx.examFindUnique.mockImplementation(async (args: any) =>
    ctx.state.exam && args?.select
      ? projectSelect(ctx.state.exam, args.select)
      : ctx.state.exam,
  );
  ctx.partFindMany.mockImplementation(async () => ctx.state.exam?.parts ?? []);
  ctx.partFindFirst.mockImplementation(
    async () => ctx.state.exam?.parts.find((p: any) => p.type === "QCM") ?? null,
  );
  ctx.sessionFindFirst.mockImplementation(async () => ctx.state.session);
  ctx.sessionFindUnique.mockImplementation(async (args: any) => {
    const row = sessionWithRelations();
    return args?.include ? projectInclude(row, args.include) : row;
  });
  ctx.sessionFindMany.mockImplementation(async (args: any) => {
    const row = sessionWithRelations();
    return [args?.select ? projectSelect(row, args.select) : row];
  });
  ctx.sessionUpdateMany.mockImplementation(async (args: any) => {
    if (!ctx.state.session) return { count: 0 };
    Object.assign(ctx.state.session, args.data);
    return { count: 1 };
  });
  ctx.sessionUpsert.mockImplementation(async (args: any) => {
    ctx.state.session = {
      id: "session-qa-open-manual",
      submittedAt: null,
      gradedAt: null,
      ...args.create,
    };
    return ctx.state.session;
  });
  ctx.examUpdate.mockImplementation(async () => ctx.state.exam);
});

describe("#482 — configuration admin (partie 1 OPEN, correction auto désactivée)", () => {
  it("crée un examen fictif dont la correction automatique est explicitement false", async () => {
    ctx.state.exam = null;
    asAdmin();
    const parts = makeOpenExamParts().map((part) => ({
      title: part.title,
      type: part.type,
      duration: part.duration,
      points: part.points,
      order: part.order,
      // Le schéma de création accepte une chaîne optionnelle, pas `null`.
      ...(part.scenario ? { scenario: part.scenario } : {}),
      questions: part.questions.map((question) => ({
        text: question.text,
        type: question.type,
        points: question.points,
        order: question.order,
        isRequired: question.isRequired,
        modelAnswer: question.modelAnswer,
        gradingNotes: question.gradingNotes,
        options: question.options.map((option) => ({
          text: option.text,
          isCorrect: option.isCorrect,
        })),
      })),
    }));

    ctx.examCreate.mockImplementation(async (args: any) => {
      const created = {
        ...args.data,
        id: QA_EXAM.id,
        parts: (args.data.parts.create as any[]).map((part, index) => ({
          ...part,
          id: `created-part-${index + 1}`,
          examId: QA_EXAM.id,
          questions: (part.questions?.create ?? []).map((q: any, qIndex: number) => ({
            ...q,
            id: `created-q-${index + 1}-${qIndex + 1}`,
            options: (q.options?.create ?? []).map((o: any) => ({ ...o })),
          })),
        })),
      };
      ctx.state.exam = created;
      return created;
    });

    const response = await createExam(
      makeRequest({
        title: QA_EXAM.title,
        description: QA_EXAM.description,
        status: "PUBLISHED",
        type: "OFFICIAL",
        scheduledAt: QA_EXAM.scheduledAt.toISOString(),
        part1AutoGrade: false,
        internshipEnabled: false,
        parts,
      }),
    );

    expect(response.status).toBe(201);
    expect(ctx.examCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          part1AutoGrade: false,
          parts: expect.objectContaining({ create: expect.any(Array) }),
        }),
      }),
    );
    expect(ctx.state.exam.parts[0].type).toBe("OPEN");
    expect(ctx.state.exam.parts[0].questions).toHaveLength(3);
    expect(ctx.state.exam.parts[0].questions[0].modelAnswer).toBe(
      "CORRIGE_TYPE_SECRET_Q1",
    );
    expect(ctx.state.exam.part1AutoGrade).toBe(false);
  });

  it("ne expose jamais le corrigé type au candidat sur GET /api/exams/[id]", async () => {
    asCandidate();
    const response = await getExam(makeRequest(undefined), params());
    expect(response.status).toBe(200);
    const body = (await response.json()) as any;
    expect(body.parts[0].type).toBe("OPEN");
    expect(body.parts[0].questions).toHaveLength(3);
    expect(body.parts[0].questions[0].text).toContain("traçabilité");
    const serialized = JSON.stringify(body);
    for (const secret of [
      "CORRIGE_TYPE_SECRET_Q1",
      "CORRIGE_TYPE_SECRET_Q2",
      "CORRIGE_TYPE_SECRET_CASE",
    ]) {
      expect(serialized).not.toContain(secret);
    }
    expect(serialized).not.toContain("gradingNotes");
    expect(serialized).not.toContain("isCorrect");
    expect(serialized).not.toContain("feedback");
    expect(body.parts[1].questions[0].options[0]).toEqual({
      id: "o-qa-yes",
      text: "Affirmation exacte",
    });
  });
});

describe("#482 — parcours candidat : brouillon, restauration et soumission", () => {
  it("restaure une réponse longue après refresh et soumet sans note automatique", async () => {
    await startSession();

    asCandidate();
    const saved = await saveDraft(
      makeRequest({
        answers: makeFullAnswers(),
        timeRemaining: 1800,
        currentPart: 1,
      }),
      params(),
    );
    expect(saved.status).toBe(200);

    // Refresh : le client relit le brouillon. Le texte est comparé octet pour
    // octet, y compris ses retours à la ligne.
    const restored = await loadDraft(makeRequest(undefined), params());
    expect(restored.status).toBe(200);
    const draft = ((await restored.json()) as any).draft;
    expect(draft.answers["q-qa-open-1"]).toBe(LONG_ANSWER);
    expect(draft.answers["q-qa-open-2"]).toBe(SHORT_ANSWER);

    const submitted = await submitCopy();
    expect(submitted.status).toBe(201);
    const body = (await submitted.json()) as any;
    expect(body.status).toBe("PENDING_REVIEW");
    // Aucune note n'est publiée au candidat tant que la copie est en attente.
    expect(body.scorePart1).toBeNull();
    expect(body.finalScore).toBeNull();
    expect(ctx.state.session.status).toBe("PENDING_REVIEW");
    expect(ctx.state.session.scorePart1).toBe(0); // aucune note auto stockée
    expect(ctx.state.session.answers["q-qa-open-1"]).toBe(LONG_ANSWER);
    expect(ctx.state.session.answers._customBareme.totalMax).toBe(60);
    expect(ctx.state.session.answers._customBareme.parts[0]).toMatchObject({
      order: 1,
      type: "OPEN",
      points: 30,
      questionIds: ["q-qa-open-1", "q-qa-open-2", "q-qa-open-3"],
    });
    expect(ctx.state.drafts.size).toBe(0); // le brouillon est nettoyé à la soumission
  });

  it("récupère le dernier brouillon sauvegardé après un échec réseau", async () => {
    await startSession();
    asCandidate();
    await saveDraft(
      makeRequest({ answers: makeFullAnswers(), timeRemaining: 1800, currentPart: 1 }),
      params(),
    );

    // Une synchronisation perdue ne détruit pas la dernière version reçue.
    ctx.saveDraftFailure = true;
    const failed = await saveDraft(
      makeRequest({
        answers: { "q-qa-open-1": "texte écrit pendant la panne", "q-qa-open-2": SHORT_ANSWER },
        timeRemaining: 1700,
        currentPart: 1,
      }),
      params(),
    );
    expect(((await failed.json()) as any).saved).toBe(false);
    ctx.saveDraftFailure = false;

    const restored = await loadDraft(makeRequest(undefined), params());
    expect(((await restored.json()) as any).draft.answers["q-qa-open-1"]).toBe(LONG_ANSWER);
  });

  it("refuse une obligatoire vide sans toucher à la session", async () => {
    await startSession();
    const { "q-qa-open-2": _omitted, ...incomplete } = makeFullAnswers();
    const response = await submitCopy(incomplete);
    expect(response.status).toBe(422);
    const body = (await response.json()) as any;
    expect(body.code).toBe("INCOMPLETE_REQUIRED");
    expect(body.missing).toEqual([
      { questionId: "q-qa-open-2", partId: "part-qa-open-1", number: 2 },
    ]);
    expect(ctx.sessionUpdateMany).not.toHaveBeenCalled();
    expect(ctx.state.session.status).toBe("IN_PROGRESS");
  });

  it("rejette une clé de question inconnue", async () => {
    await startSession();
    const response = await submitCopy({
      ...makeFullAnswers(),
      "q-qa-inconnue": "réponse fantôme",
    });
    expect(response.status).toBe(400);
    expect(ctx.sessionUpdateMany).not.toHaveBeenCalled();
    expect(ctx.state.session.answers).toBeUndefined();
  });

  it("rejette une réponse trop longue sans troncature ni persistance", async () => {
    await startSession();
    const tooLong = "x".repeat(20_001);
    const response = await submitCopy({ ...makeFullAnswers(), "q-qa-open-1": tooLong });
    expect(response.status).toBe(400);
    expect(ctx.sessionUpdateMany).not.toHaveBeenCalled();
    expect(ctx.state.session.answers).toBeUndefined();
    // Aucun extrait tronqué ne fuite dans la réponse d'erreur.
    expect(await response.text()).not.toContain("xxxx");
  });
});

describe("#482 — consultation admin, correction manuelle et publication", () => {
  it("lit les réponses intégrales puis corrige conformément au barème", async () => {
    await startSession();
    expect((await submitCopy()).status).toBe(201);

    asAdmin();
    const adminRead = await getAdminSubmission(makeRequest(undefined), submissionParams());
    expect(adminRead.status).toBe(200);
    const submission = (await adminRead.json()) as any;
    expect(submission.answers["q-qa-open-1"]).toBe(LONG_ANSWER);
    expect(submission.answers["q-qa-open-2"]).toBe(SHORT_ANSWER);
    // Le correcteur, lui, voit le corrigé type (jamais le candidat).
    expect(submission.exam.parts[0].questions[0].modelAnswer).toBe(
      "CORRIGE_TYPE_SECRET_Q1",
    );

    const corrected = await correctSubmission(
      makeRequest({ partScores: FULL_MANUAL_SCORES, observations: "Copie traitée." }),
      submissionParams(),
    );
    expect(corrected.status).toBe(200);
    const graded = (await corrected.json()) as any;
    expect(graded.submission.status).toBe("GRADED");
    expect(graded.submission.partScores).toEqual(FULL_MANUAL_SCORES);
    // Agrégation par TYPE : la longue réponse OPEN alimente scorePart2.
    expect(graded.submission.scorePart2).toBe(27);
    expect(graded.submission.scorePart1).toBe(20);
    expect(graded.submission.scorePart3).toBe(10);
    expect(graded.submission.totalScore).toBe(57);
    expect(graded.submission.finalScore).toBe(95);
    expect(graded.submission.maxScore).toBe(60);
    expect(ctx.issueExamAttestation).toHaveBeenCalledWith("session-qa-open-manual");
    expect(ctx.sendExamResults).toHaveBeenCalledWith(
      QA_CANDIDATE.email,
      QA_CANDIDATE.name,
      QA_EXAM.title,
      95,
      true,
      "OFFICIAL",
      true,
    );
    expect(ctx.state.session.answers["q-qa-open-1"]).toBe(LONG_ANSWER);
    expect(ctx.state.session.answers._partScores).toEqual(FULL_MANUAL_SCORES);
  });

  it("refuse une note au-dessus du barème, une clé inconnue et une correction partielle", async () => {
    await startSession();
    expect((await submitCopy()).status).toBe(201);
    asAdmin();
    // On isole les effets de la soumission de ceux des corrections refusées.
    vi.clearAllMocks();
    asAdmin();

    for (const [label, scores, message] of [
      ["note > barème", { ...FULL_MANUAL_SCORES, "1": 31 }, /ne peut pas dépasser 30 pts/],
      ["clé inconnue", { ...FULL_MANUAL_SCORES, "99": 5 }, /Partie 99 inconnue/],
      ["correction partielle", { "1": 27 }, /Partie 2 non corrigée/],
    ] as const) {
      const response = await correctSubmission(
        makeRequest({ partScores: scores }),
        submissionParams(),
      );
      expect(response.status, label).toBe(400);
      expect((await response.json() as any).error).toMatch(message);
      expect(ctx.sessionUpdateMany, label).not.toHaveBeenCalled();
      expect(ctx.createNotification, label).not.toHaveBeenCalled();
      expect(ctx.issueExamAttestation, label).not.toHaveBeenCalled();
    }
    expect(ctx.state.session.status).toBe("PENDING_REVIEW");
  });

  it("masque les notes et le corrigé type au candidat avant publication", async () => {
    await startSession();
    expect((await submitCopy()).status).toBe(201);
    asCandidate();

    const list = await getResults(makeRequest(undefined));
    expect(list.status).toBe(200);
    const listBody = (await list.json()) as any;
    expect(listBody.results[0].status).toBe("PENDING_REVIEW");
    expect(listBody.results[0].scorePart1).toBeNull();
    expect(listBody.results[0].totalScore).toBeNull();
    expect(listBody.results[0].finalScore).toBeNull();
    expect(listBody.results[0].partScores).toEqual([]);

    const detail = await getResultDetail(makeRequest(undefined), submissionParams());
    expect(detail.status).toBe(200);
    const detailBody = (await detail.json()) as any;
    expect(detailBody.score).toBeNull();
    expect(detailBody.totalScore).toBeNull();
    expect(detailBody.observations).toBeNull();
    expect(detailBody.partScores).toEqual([]);
    expect(detailBody.answers).toEqual({
      _customBareme: ctx.state.session.answers._customBareme,
    });
    for (const serialized of [JSON.stringify(listBody), JSON.stringify(detailBody)]) {
      expect(serialized).not.toContain("CORRIGE_TYPE_SECRET");
      expect(serialized).not.toContain("gradingNotes");
      expect(serialized).not.toContain("isCorrect");
      expect(serialized).not.toContain("_partScores");
    }
  });

  it("garde les notes masquées après correction quand showResults=false", async () => {
    ctx.state.exam.showResults = false;
    await startSession();
    expect((await submitCopy()).status).toBe(201);

    asAdmin();
    const corrected = await correctSubmission(
      makeRequest({ partScores: FULL_MANUAL_SCORES }),
      submissionParams(),
    );
    expect(corrected.status).toBe(200);
    expect(((await corrected.json()) as any).passed).toBe(true);
    expect(ctx.sendExamResults).not.toHaveBeenCalled();
    expect(ctx.createNotification).toHaveBeenCalledWith(
      expect.objectContaining({ title: "Correction disponible" }),
    );

    asCandidate();
    const detail = await getResultDetail(makeRequest(undefined), submissionParams());
    const body = (await detail.json()) as any;
    expect(body.status).toBe("GRADED");
    expect(body.score).toBeNull();
    expect(body.scorePart1).toBeNull();
    expect(body.totalScore).toBeNull();
    expect(body.finalScore).toBeNull();
    expect(body.passed).toBeNull();
    expect(body.partScores).toEqual([]);
    expect(JSON.stringify(body)).not.toContain("CORRIGE_TYPE_SECRET");
  });

  it("expose les notes au candidat après publication quand showResults=true", async () => {
    await startSession();
    expect((await submitCopy()).status).toBe(201);
    asAdmin();
    expect(
      (await correctSubmission(makeRequest({ partScores: FULL_MANUAL_SCORES }), submissionParams()))
        .status,
    ).toBe(200);

    asCandidate();
    const detail = await getResultDetail(makeRequest(undefined), submissionParams());
    const body = (await detail.json()) as any;
    expect(body.status).toBe("GRADED");
    expect(body.scorePart2).toBe(27);
    expect(body.totalScore).toBe(57);
    expect(body.finalScore).toBe(95);
    expect(body.partScores).toEqual([
      { order: 1, title: "Questions ouvertes", type: "OPEN", points: 30, score: 27 },
      { order: 2, title: "QCM de non-régression", type: "QCM", points: 20, score: 20 },
      { order: 3, title: "Étude de cas de non-régression", type: "CASE_STUDY", points: 10, score: 10 },
    ]);
    expect(JSON.stringify(body)).not.toContain("CORRIGE_TYPE_SECRET");
    expect(JSON.stringify(body)).not.toContain("gradingNotes");
  });

  it("ne crée aucun doublon ni effet de seconde soumission", async () => {
    await startSession();
    const first = await submitCopy();
    expect(first.status).toBe(201);
    const answerSnapshot = JSON.stringify(ctx.state.session.answers);
    const updateCount = ctx.sessionUpdateMany.mock.calls.length;
    // #476 ajoute une entrée ATTESTATION_ISSUE_STATE : seuls les audits
    // EXAM_SUBMITTED doivent rester inchangés lors d'un rejeu.
    const submittedAudits = () =>
      ctx.createAuditLog.mock.calls.filter(
        (call: any[]) => call[0]?.action === "EXAM_SUBMITTED",
      ).length;
    const auditCount = submittedAudits();

    const second = await submitCopy();
    // #474 — rejeu idempotent (200 + `replayed`) sans nouvel effet métier.
    expect(second.status).toBe(200);
    expect((await second.json()).replayed).toBe(true);
    expect(ctx.sessionUpdateMany).toHaveBeenCalledTimes(updateCount);
    expect(submittedAudits()).toBe(auditCount);
    expect(JSON.stringify(ctx.state.session.answers)).toBe(answerSnapshot);
    expect(ctx.state.drafts.size).toBe(0);
  });
});
