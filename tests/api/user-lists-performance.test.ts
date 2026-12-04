/**
 * Issue #489 — les listes candidat ne chargent plus `answers`.
 *
 * Pour `/api/user/exams` et `/api/user/results`, ce test instrumente les
 * mocks Prisma (qui respectent `select`/`take` comme Prisma le ferait) et
 * vérifie :
 *  1. la colonne JSONB `answers` n'est jamais sélectionnée ;
 *  2. la page est bornée côté serveur (25 par défaut) avec curseur stable ;
 *  3. les stats viennent d'une agrégation SQL (une ligne) et restent
 *      exactes quand la liste est paginée ;
 *  4. les réponses sont explicitement `private, no-store`.
 */
import { describe, it, expect, beforeEach, vi } from "vitest";

const PAST = new Date("2026-01-01T00:00:00.000Z");

interface RecordedCall {
  name: string;
  args: unknown[];
  resultBytes: number;
}

const db = vi.hoisted(() => {
  const calls: RecordedCall[] = [];
  let sessions: any[] = [];
  let exams: any[] = [];
  let examsStatsRow: any = null;
  let resultsStatsRow: any = null;
  let baremeMax = new Map<string, number>();
  let baremes = new Map<string, Record<string, number>>();
  let partScores = new Map<string, Record<string, number>>();

  function setScenario(options: {
    sessions?: any[];
    exams?: any[];
    examsStatsRow?: any;
    resultsStatsRow?: any;
    baremeMax?: Map<string, number>;
    baremes?: Map<string, Record<string, number>>;
    partScores?: Map<string, Record<string, number>>;
  }) {
    sessions = options.sessions ?? [];
    exams = options.exams ?? [];
    examsStatsRow = options.examsStatsRow ?? null;
    resultsStatsRow = options.resultsStatsRow ?? null;
    baremeMax = options.baremeMax ?? new Map();
    baremes = options.baremes ?? new Map();
    partScores = options.partScores ?? new Map();
    calls.length = 0;
  }

  function project(row: any, select?: Record<string, any>): any {
    if (!select) return row;
    const out: Record<string, unknown> = {};
    for (const [key, enabled] of Object.entries(select)) {
      if (!enabled) continue;
      out[key] =
        key === "exam" && row.exam
          ? project(row.exam, (select.exam as { select?: Record<string, any> })?.select)
          : row[key];
    }
    return out;
  }

  async function record<T>(name: string, args: unknown[], produce: () => T | Promise<T>): Promise<T> {
    const result = await produce();
    calls.push({
      name,
      args,
      resultBytes: Buffer.byteLength(JSON.stringify(result ?? null)),
    });
    return result;
  }

  const sessionFindMany = vi.fn(async (...args: any[]) =>
    record("examSession.findMany", args, () => {
      const query = args[0] ?? {};
      const take = query.take;
      let page = sessions;
      if (query.cursor?.id) {
        const index = page.findIndex((s) => s.id === query.cursor.id);
        page = index >= 0 ? page.slice(index + (query.skip ?? 0)) : [];
      }
      if (typeof take === "number") page = page.slice(0, take);
      return page.map((s) => project(s, query.select));
    }),
  );

  const examFindMany = vi.fn(async (...args: any[]) =>
    record("exam.findMany", args, () => {
      const take = args[0]?.take;
      const page = typeof take === "number" ? exams.slice(0, take) : exams;
      return page.map((e) => project(e, args[0]?.select));
    }),
  );

  const queryRaw = vi.fn(async (...args: any[]) => {
    const sql = args[0];
    const text = String(sql?.strings?.join(" ") ?? sql);
    if (text.includes('"passedExams"')) {
      return record("resultsStats.queryRaw", args, () => [resultsStatsRow]);
    }
    if (text.includes('"inProgress"')) {
      return record("examsStats.queryRaw", args, () => [examsStatsRow]);
    }
    if (text.includes("_partScores")) {
      const ids: string[] = Array.isArray(sql?.values) ? sql.values : [];
      return record("partScores.queryRaw", args, () =>
        ids
          .filter((id) => partScores.has(id))
          .map((id) => ({ id, partScores: partScores.get(id) })),
      );
    }
    if (text.includes("'_customBareme'")) {
      const ids: string[] = Array.isArray(sql?.values) ? sql.values : [];
      const isFull = text.includes('AS "bareme"');
      return record("bareme.queryRaw", args, () => {
        const rows: Array<{ id: string; bareme?: unknown; totalMax?: unknown }> = [];
        for (const id of ids) {
          if (isFull && baremes.has(id)) rows.push({ id, bareme: baremes.get(id) });
          if (!isFull && baremeMax.has(id)) rows.push({ id, totalMax: baremeMax.get(id) });
        }
        return rows;
      });
    }
    return record("other.queryRaw", args, () => []);
  });

  return {
    calls,
    setScenario,
    userFindUnique: vi.fn(async () => ({ id: "user-1", identityStatus: "VERIFIED" })),
    enrollmentFindMany: vi.fn(async () => []),
    sessionFindMany,
    examFindMany,
    queryRaw,
  };
});

vi.mock("@/lib/prisma", () => ({
  prisma: {
    user: { findUnique: db.userFindUnique },
    examSession: { findMany: db.sessionFindMany },
    exam: { findMany: db.examFindMany },
    examEnrollment: { findMany: db.enrollmentFindMany },
    $queryRaw: db.queryRaw,
  },
}));

const auth = vi.hoisted(() => ({ getCurrentUser: vi.fn() }));
vi.mock("@/lib/auth", () => ({ getCurrentUser: auth.getCurrentUser }));

import { GET as getExams } from "../../app/api/user/exams/route";
import { GET as getResults } from "../../app/api/user/results/route";

/** Session avec ~26 Ko de réponses : 30 sessions ≈ 780 Ko d'`answers`. */
function makeSession(index: number, status = "COMPLETED"): any {
  const answers: Record<string, unknown> = {};
  for (let q = 0; q < 200; q += 1) {
    answers[`q-${q}`] = { choice: q % 4, trace: "x".repeat(100) };
  }
  answers._customBareme = { version: 1, totalMax: 100, maxPart1: 40, maxPart2: 40, maxPart3: 20 };
  answers._partScores = { 1: 15, 2: 30, 3: 18 };
  return {
    id: `session-${index}`,
    examId: `exam-${index}`,
    totalScore: 63,
    finalScore: 0,
    status,
    submittedAt: new Date(PAST.getTime() - index * 3_600_000),
    resultsPublishedAt: null,
    scorePart1: 15,
    scorePart2: 30,
    scorePart3: 18,
    internshipScore: null,
    gradedAt: new Date(PAST.getTime() - index * 3_600_000),
    answers,
    exam: {
      id: `exam-${index}`,
      title: `Examen ${index}`,
      name: `Examen ${index}`,
      description: "Énoncé",
      totalPoints: 100,
      part1Points: 40,
      part2Points: 40,
      part3Points: 20,
      part1Enabled: true,
      part2Enabled: true,
      part3Enabled: true,
      internshipEnabled: false,
      passingScore: 65,
      showResults: true,
      duration: 3600,
      part1Questions: 20,
      part2Questions: 10,
      type: "OFFICIAL",
      status: "PUBLISHED",
      scheduledAt: new Date("2025-01-01T00:00:00.000Z"),
      opensOn: new Date("2025-01-01T00:00:00.000Z"),
      parts: [
        { id: "p1", order: 1, title: "Partie 1", type: "QCM", points: 40 },
        { id: "p2", order: 2, title: "Partie 2", type: "QCM", points: 40 },
        { id: "p3", order: 3, title: "Partie 3", type: "QCM", points: 20 },
      ],
    },
  };
}

function callByName(name: string) {
  return db.calls.filter((call) => call.name === name);
}

beforeEach(() => {
  vi.clearAllMocks();
  db.calls.length = 0;
  auth.getCurrentUser.mockResolvedValue({ id: "user-1" } as never);
  db.setScenario({ sessions: [], exams: [] });
});

describe("GET /api/user/exams sans answers (#489)", () => {
  it("borne la page à 25, ne lit jamais answers, stats SQL exactes", async () => {
    const sessions = Array.from({ length: 30 }, (_, i) => makeSession(i));
    const rawAnswersBytes = sessions.reduce(
      (sum, s) => sum + Buffer.byteLength(JSON.stringify(s.answers)),
      0,
    );
    db.setScenario({
      sessions,
      exams: [],
      baremeMax: new Map([["session-0", 80]]),
      examsStatsRow: { sessions: 30, completed: 30, inProgress: 0, passed: 30, available: 0 },
    });

    const res = await getExams(new Request("http://localhost/api/user/exams"));
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toContain("no-store");
    const body = await res.json();

    // Page bornée + curseur, stats globales SQL (30, pas 25).
    expect(body.exams).toHaveLength(25);
    expect(body.nextCursor).toBe("session-24");
    expect(body.stats).toMatchObject({ total: 30, completed: 30, available: 0 });
    // Barème cibré sans answers : 80 pour la première, repli sinon.
    expect(body.exams[0]).toMatchObject({ maxScore: 80 });
    expect(body.exams[1]).toMatchObject({ maxScore: 100 });

    const sessionCalls = callByName("examSession.findMany");
    expect(sessionCalls).toHaveLength(1);
    const sessionQuery = sessionCalls[0].args[0] as { take?: number; select?: Record<string, unknown> };
    expect(sessionQuery.take).toBe(25);
    expect(sessionQuery.select).not.toHaveProperty("answers");
    expect(rawAnswersBytes).toBeGreaterThan(600_000);
    expect(sessionCalls[0].resultBytes).toBeLessThan(150_000);

    const statsCalls = callByName("examsStats.queryRaw");
    expect(statsCalls).toHaveLength(1);

    // Deuxième page via curseur.
    db.calls.length = 0;
    const res2 = await getExams(
      new Request("http://localhost/api/user/exams?cursor=session-24"),
    );
    const body2 = await res2.json();
    expect(body2.exams).toHaveLength(5);
    expect(body2.nextCursor).toBeNull();
  });
});

describe("GET /api/user/results sans answers (#489)", () => {
  it("extrait barème et parties en ciblé, stats SQL, moyenne null sans notes", async () => {
    // 2 corrigées visibles + 1 en correction (notes masquées).
    const sessions = [makeSession(0), makeSession(1), makeSession(2, "SUBMITTED")];
    db.setScenario({
      sessions,
      baremes: new Map([["session-0", { totalMax: 80, maxPart1: 32, maxPart2: 32, maxPart3: 16 }]]),
      partScores: new Map([
        ["session-0", { 1: 15, 2: 30, 3: 18 }],
        ["session-2", { 1: 10, 2: 10, 3: 10 }],
      ]),
      resultsStatsRow: {
        totalExams: 3,
        correctedExams: 2,
        passedExams: 2,
        failedExams: 0,
        pendingReview: 0,
        averageScore: 79,
        bestScore: 79,
      },
    });

    const res = await getResults(new Request("http://localhost/api/user/results"));
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toContain("no-store");
    const body = await res.json();

    expect(body.results).toHaveLength(3);
    expect(body.nextCursor).toBeNull();
    expect(body.stats).toMatchObject({ totalExams: 3, averageScore: 79 });
    // Barème ciblé : maxPart1 32 (pas 40) pour la première copie.
    expect(body.results[0]).toMatchObject({ maxScore: 80, maxPart1: 32 });
    expect(body.results[0].partScores).toHaveLength(3);
    expect(body.results[0].partScores[0]).toMatchObject({ order: 1, score: 15 });
    // Copie non corrigée : aucune note exposée.
    expect(body.results[2]).toMatchObject({ finalScore: null, partScores: [] });

    const sessionCalls = callByName("examSession.findMany");
    expect(sessionCalls).toHaveLength(1);
    const sessionQuery = sessionCalls[0].args[0] as { take?: number; select?: Record<string, unknown> };
    expect(sessionQuery.take).toBe(25);
    expect(sessionQuery.select).not.toHaveProperty("answers");
    expect(callByName("resultsStats.queryRaw")).toHaveLength(1);
  });
});
