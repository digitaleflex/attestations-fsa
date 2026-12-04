/**
 * Issue #475 — dashboard-data avec un historique volumineux.
 *
 * Ce test ne touche pas à la base : il instrumente les mocks Prisma pour
 * mesurer trois choses sur une requête `GET /api/user/dashboard-data` :
 *   1. le NOMBRE de lectures de sessions (doit rester à UNE) ;
 *   2. le VOLUME réellement transféré (les `answers` volumineux ne doivent
 *      jamais faire partie du résultat d'une requête de synthèse) ;
 *   3. la LATENCE, comparée entre 100 et 500 sessions (le travail côté route
 *      doit rester borné quand l'historique grandit au-delà de la page).
 *
 * Les mocks respectent `select` et `take` comme Prisma le ferait : un champ
 * non sélectionné n'est pas compté dans le volume transféré.
 */
import { vi, describe, it, expect, beforeEach } from "vitest";

const PAST = new Date("2026-01-01T00:00:00.000Z");

interface RecordedCall {
  name: string;
  args: any[];
  argsBytes: number;
  resultBytes: number;
}

const db = vi.hoisted(() => {
  const calls: RecordedCall[] = [];
  let sessions: any[] = [];
  let exams: any[] = [];
  let attestations: any[] = [];
  let statsRow: any = {
    totalExams: 0,
    totalMockExams: 0,
    examsPassed: 0,
    mockExamsPassed: 0,
    averageRaw: 0,
  };
  let baremes = new Map<string, number>();
  let locks = new Map<string, boolean>();

  function setScenario(options: {
    sessions?: any[];
    exams?: any[];
    attestations?: any[];
    statsRow?: any;
    baremes?: Map<string, number>;
    locks?: Map<string, boolean>;
  }) {
    sessions = options.sessions ?? [];
    exams = options.exams ?? [];
    attestations = options.attestations ?? [];
    statsRow = options.statsRow ?? {
      totalExams: 0,
      totalMockExams: 0,
      examsPassed: 0,
      mockExamsPassed: 0,
      averageRaw: 0,
    };
    baremes = options.baremes ?? new Map();
    locks = options.locks ?? new Map();
    calls.length = 0;
  }

  /** Projection `select` + `take` — le volume mesuré est celui de Prisma. */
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
      argsBytes: Buffer.byteLength(JSON.stringify(args ?? [])),
      resultBytes: Buffer.byteLength(JSON.stringify(result ?? null)),
    });
    return result;
  }

  const profile = {
    id: "user-1",
    name: "Alice",
    email: "alice@example.test",
    role: "USER",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    examId: null,
    formationId: null,
    formation: null,
    fsaCode: "FSA-TEST",
    identityStatus: "VERIFIED",
    reclamations: [],
  };

  return {
    calls,
    setScenario,
    profile,
    userFindUnique: vi.fn(async (...args: unknown[]) =>
      record("user.findUnique", args, () => profile),
    ),
    attestationFindMany: vi.fn(async (...args: unknown[]) =>
      record("attestation.findMany", args, () => attestations),
    ),
    sessionFindMany: vi.fn(async (...args: any[]) =>
      record("examSession.findMany", args, () => {
        const take = args[0]?.take;
        const page = typeof take === "number" ? sessions.slice(0, take) : sessions;
        return page.map((s) => project(s, args[0]?.select));
      }),
    ),
    examFindMany: vi.fn(async (...args: any[]) =>
      record("exam.findMany", args, () => {
        const take = args[0]?.take;
        const page = typeof take === "number" ? exams.slice(0, take) : exams;
        return page.map((e) => project(e, args[0]?.select));
      }),
    ),
    notificationFindMany: vi.fn(async (...args: unknown[]) =>
      record("notification.findMany", args, () => []),
    ),
    notificationCount: vi.fn(async (...args: unknown[]) =>
      record("notification.count", args, () => 0),
    ),
    enrollmentFindMany: vi.fn(async (...args: unknown[]) =>
      record("examEnrollment.findMany", args, () => []),
    ),
    internshipFindMany: vi.fn(async (...args: unknown[]) =>
      record("internshipRequest.findMany", args, () => []),
    ),
    queryRaw: vi.fn(async (...args: any[]) => {
      const sql = args[0];
      const text = String(sql?.strings?.join(" ") ?? sql);
      if (text.includes('"totalExams"')) {
        return record("stats.queryRaw", args, () => [statsRow]);
      }
      if (text.includes("_customBareme")) {
        const ids: string[] = Array.isArray(sql?.values) ? sql.values : [];
        return record("bareme.queryRaw", args, () =>
          ids
            .filter((id) => baremes.has(id))
            .map((id) => ({ id, totalMax: baremes.get(id) })),
        );
      }
      if (text.includes("DISTINCT ON")) {
        return record("locks.queryRaw", args, () =>
          [...locks].map(([formationId, showResults]) => ({ formationId, showResults })),
        );
      }
      return record("other.queryRaw", args, () => []);
    }),
  };
});

vi.mock("@/lib/prisma", () => ({
  prisma: {
    user: { findUnique: db.userFindUnique },
    attestation: { findMany: db.attestationFindMany },
    examSession: { findMany: db.sessionFindMany },
    exam: { findMany: db.examFindMany },
    notification: { findMany: db.notificationFindMany, count: db.notificationCount },
    examEnrollment: { findMany: db.enrollmentFindMany },
    internshipRequest: { findMany: db.internshipFindMany },
    $queryRaw: db.queryRaw,
  },
}));

const auth = vi.hoisted(() => ({ getCurrentUser: vi.fn() }));
vi.mock("@/lib/auth", () => ({ getCurrentUser: auth.getCurrentUser }));

import { GET as getDashboard } from "../../app/api/user/dashboard-data/route";

/** Session avec ~20 Ko de réponses : 500 sessions = ~10 Mo de `answers`. */
function makeSession(index: number): any {
  const answers: Record<string, unknown> = {};
  for (let q = 0; q < 100; q += 1) {
    answers[`q-${q}`] = { choice: q % 4, trace: "x".repeat(100) };
  }
  answers._customBareme = { version: 1, totalMax: 100, parts: [] };
  return {
    id: `session-${index}`,
    examId: `exam-${index}`,
    totalScore: 70,
    finalScore: 70,
    status: "COMPLETED",
    submittedAt: new Date(PAST.getTime() - index * 3_600_000),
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
      passingScore: 65,
      showResults: true,
      duration: 3600,
      part1Questions: 20,
      part2Questions: 10,
      type: "OFFICIAL",
      formationId: "formation-1",
    },
  };
}

function makeSessions(count: number) {
  return Array.from({ length: count }, (_, index) => makeSession(index));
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

describe("GET /dashboard-data — historique volumineux (#475)", () => {
  it("lit les sessions une seule fois, sans answers, et borne la page affichée", async () => {
    const sessions = makeSessions(500);
    const rawAnswersBytes = sessions.reduce(
      (sum, s) => sum + Buffer.byteLength(JSON.stringify(s.answers)),
      0,
    );
    db.setScenario({
      sessions,
      exams: makeSessions(300).map((s) => s.exam),
      // Une attestation rattachée à une formation déclenche l'agrégation SQL
      // de verrouillage (au lieu d'un court-circuit sur une liste vide).
      attestations: [{
        id: "att-1",
        formationId: "formation-1",
        status: "VALIDATED",
        issuedAt: PAST,
      }],
      statsRow: {
        totalExams: 500,
        totalMockExams: 0,
        examsPassed: 420,
        mockExamsPassed: 0,
        averageRaw: 78.4,
      },
      baremes: new Map([["session-0", 80]]),
      locks: new Map([["formation-1", true]]),
    });

    const started = performance.now();
    const res = await getDashboard(new Request("http://localhost/api/user/dashboard-data"));
    const elapsedMs = performance.now() - started;
    expect(res.status).toBe(200);
    const body = await res.json();

    // Contrat de réponse inchangé (mêmes clés) ; la liste est bornée.
    expect(Object.keys(body)).toEqual([
      "profile", "attestations", "exams", "notifications", "statistics",
    ]);
    expect(body.exams.exams).toHaveLength(100);
    expect(body.statistics.overview.totalExams).toBe(500);
    expect(body.statistics.overview.examsPassed).toBe(420);
    expect(body.statistics.overview.averageScore).toBe(78);
    // Barème figé extrait sans charger `answers`.
    expect(body.exams.exams[0]).toMatchObject({ maxScore: 80, score: 70 });
    expect(body.exams.exams[1]).toMatchObject({ maxScore: 100 });

    // 1 seule lecture de sessions (avant : 3 findMany, dont 2 avec answers).
    const sessionCalls = callByName("examSession.findMany");
    expect(sessionCalls).toHaveLength(1);
    const sessionCall = sessionCalls[0];
    expect(sessionCall.args[0].take).toBe(100);
    expect(sessionCall.args[0].select).not.toHaveProperty("answers");
    expect(Object.keys(sessionCall.args[0].select.exam.select).sort()).toEqual([
      "description", "duration", "name", "part1Enabled", "part1Points",
      "part1Questions", "part2Enabled", "part2Points", "part2Questions",
      "part3Enabled", "part3Points", "passingScore", "showResults", "title",
      "totalPoints", "type",
    ].sort());

    // Volume : les ~10 Mo de réponses ne sont pas transférés ; la page
    // sélectionnée pèse quelques dizaines de Ko.
    expect(rawAnswersBytes).toBeGreaterThan(5_000_000);
    expect(sessionCall.resultBytes).toBeLessThan(150_000);

    // Agrégations : 3 requêtes SQL, une ligne pour les compteurs, un scalaire
    // par session affichée pour le barème, une ligne par formation.
    expect(callByName("stats.queryRaw")).toHaveLength(1);
    expect(callByName("bareme.queryRaw")).toHaveLength(1);
    expect(callByName("locks.queryRaw")).toHaveLength(1);
    const baremeCall = callByName("bareme.queryRaw")[0];
    expect((baremeCall.args[0].values as string[])).toEqual(
      sessions.slice(0, 100).map((s) => s.id),
    );
    // Régression SQL : la clé figée doit être lue avec des littéraux JSON
    // bien fermés. Un `->'_customBareme"` invalide cassait la route en base.
    const sqlOf = (call: RecordedCall) =>
      String((call.args[0] as { strings?: readonly string[] })?.strings?.join(" ") ?? call.args[0]);
    expect(sqlOf(baremeCall)).toContain(`->'_customBareme'->>'totalMax'`);
    expect(sqlOf(baremeCall)).toContain(`->'_customBareme'->'totalMax'`);
    expect(sqlOf(callByName("stats.queryRaw")[0])).not.toContain('"answers"');

    // Les examens annoncés sont bornés et sélectionnés explicitement.
    const examCall = callByName("exam.findMany")[0];
    expect(examCall.args[0].take).toBe(100);
    expect(examCall.args[0].select).toHaveProperty("id");

    // Latence observée (informationnelle dans le message en cas d'échec).
    expect(elapsedMs, `500 sessions traitées en ${elapsedMs.toFixed(1)} ms`).toBeLessThan(2_000);
  });

  it("garde un nombre de requêtes et un volume stables de 100 à 500 sessions", async () => {
    async function run(count: number) {
      db.setScenario({
        sessions: makeSessions(count),
        statsRow: {
          totalExams: count,
          totalMockExams: 0,
          examsPassed: 0,
          mockExamsPassed: 0,
          averageRaw: 0,
        },
      });
      const started = performance.now();
      const res = await getDashboard(new Request("http://localhost/api/user/dashboard-data"));
      const elapsedMs = performance.now() - started;
      expect(res.status).toBe(200);
      await res.json();
      return {
        elapsedMs,
        calls: [...db.calls],
        transferred: db.calls.reduce((sum, c) => sum + c.resultBytes + c.argsBytes, 0),
      };
    }

    // 100 et 500 remplissent tous deux la page de 100 sessions : au-delà de
    // la borne, ni le volume ni le nombre de requêtes ne doivent croître.
    // (En dessous de 100, la page est naturellement plus courte — ce n'est
    // pas une régression, c'est la limite qui ne joue pas encore.)
    const small = await run(100);
    const large = await run(500);

    const names = (calls: RecordedCall[]) =>
      calls.map((c) => c.name).sort();
    expect(names(large.calls)).toEqual(names(small.calls));
    expect(large.calls.filter((c) => c.name === "examSession.findMany")).toHaveLength(1);

    // Même volume transféré : l'historique au-delà de la page ne remonte pas.
    expect(large.transferred).toBeLessThan(small.transferred + 2_000);
    expect(
      large.elapsedMs,
      `100 sessions : ${small.elapsedMs.toFixed(1)} ms / 500 sessions : ${large.elapsedMs.toFixed(1)} ms`,
    ).toBeLessThan(Math.max(small.elapsedMs * 5, 100));
  });
});
