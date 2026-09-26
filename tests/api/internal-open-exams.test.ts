/**
 * Non-régression — cron interne d'ouverture des examens planifiés.
 *
 * Spécification : docs/specs/2026-09-25-exam-scheduling-design.md
 *   - `POST /api/internal/exams/open` authentifié par
 *     `Authorization: Bearer $CRON_SECRET` ;
 *   - aucune mutation si le secret est absent ou incorrect ;
 *   - `updateMany` conditionnel et idempotent ;
 *   - journal `AuditLog` pour chaque bascule ;
 *   - invalidation du cache des examens ;
 *   - aucune donnée publique révélée dans la réponse.
 *
 * Implémentation attendue : `app/api/internal/exams/open/route.ts` (POST).
 */
import { vi, describe, it, expect, beforeEach, afterAll } from "vitest";

const db = vi.hoisted(() => ({
  examFindMany: vi.fn(),
  examUpdateMany: vi.fn(),
  auditLogCreate: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    exam: {
      findMany: db.examFindMany,
      updateMany: db.examUpdateMany,
    },
    auditLog: { create: db.auditLogCreate },
  },
}));

const deps = vi.hoisted(() => ({
  createAuditLog: vi.fn(),
  revalidateTag: vi.fn(),
}));

vi.mock("@/lib/audit", () => ({ createAuditLog: deps.createAuditLog }));
vi.mock("next/cache", () => ({ revalidateTag: deps.revalidateTag }));

import { POST } from "../../app/api/internal/exams/open/route";

const CRON_SECRET = "secret-de-test-cron";
const ORIGINAL_SECRET = process.env.CRON_SECRET;

const DUE_EXAMS = [
  { id: "exam-1", status: "SCHEDULED", scheduledAt: new Date("2020-01-01T08:00:00Z") },
  { id: "exam-2", status: "SCHEDULED", scheduledAt: new Date("2020-01-01T09:00:00Z") },
];

function callCron(authorization?: string) {
  return POST(
    new Request("http://localhost/api/internal/exams/open", {
      method: "POST",
      headers: authorization ? { authorization } : {},
    }),
  );
}

function callCronWithSecret() {
  return callCron(`Bearer ${CRON_SECRET}`);
}

/** Le journal peut passer par `createAuditLog` ou par `prisma.auditLog.create`. */
function auditCalls(): unknown[][] {
  return [
    ...deps.createAuditLog.mock.calls,
    ...db.auditLogCreate.mock.calls,
  ];
}

beforeEach(() => {
  vi.clearAllMocks();
  process.env.CRON_SECRET = CRON_SECRET;
  db.examFindMany.mockResolvedValue(DUE_EXAMS as never);
  db.examUpdateMany.mockResolvedValue({ count: 2 } as never);
  deps.createAuditLog.mockResolvedValue(undefined as never);
  db.auditLogCreate.mockResolvedValue(undefined as never);
});

afterAll(() => {
  if (ORIGINAL_SECRET === undefined) delete process.env.CRON_SECRET;
  else process.env.CRON_SECRET = ORIGINAL_SECRET;
});

describe("POST /api/internal/exams/open — secret", () => {
  it("refuse sans en-tête Authorization", async () => {
    const res = await callCron();
    expect([401, 403]).toContain(res.status);
  });

  it("refuse un secret incorrect", async () => {
    const res = await callCron("Bearer mauvais-secret");
    expect([401, 403]).toContain(res.status);
  });

  it("refuse un schéma d'authentification autre que Bearer", async () => {
    const res = await callCron(CRON_SECRET);
    expect([401, 403]).toContain(res.status);
  });

  it("aucune mutation lorsque le secret est absent ou incorrect", async () => {
    await callCron();
    await callCron("Bearer mauvais-secret");
    expect(db.examUpdateMany).not.toHaveBeenCalled();
    expect(db.examFindMany).not.toHaveBeenCalled();
  });

  it("aucun journal écrit lorsque le secret est incorrect", async () => {
    await callCron("Bearer mauvais-secret");
    expect(auditCalls()).toHaveLength(0);
  });

  it("accepte le bon secret", async () => {
    const res = await callCronWithSecret();
    expect(res.status).toBe(200);
  });
});

describe("POST /api/internal/exams/open — bascule conditionnelle", () => {
  it("bascule uniquement les SCHEDULED échus", async () => {
    const res = await callCronWithSecret();
    expect(res.status).toBe(200);
    const args = db.examUpdateMany.mock.calls[0][0] as {
      where: { status?: unknown; scheduledAt?: unknown; opensOn?: unknown };
      data: { status?: unknown };
    };
    expect(args.where.status).toBe("SCHEDULED");
    // Filtre temporel obligatoire : jamais de bascule en masse.
    expect(args.where.scheduledAt ?? args.where.opensOn).toBeDefined();
    expect(args.data.status).toBe("PUBLISHED");
  });

  it("ne touche ni aux PUBLISHED, ni aux DRAFT, ni aux ARCHIVED", async () => {
    await callCronWithSecret();
    const args = db.examUpdateMany.mock.calls[0][0] as { where: { status: string } };
    expect(args.where.status).toBe("SCHEDULED");
    expect(args.where.status).not.toBe("PUBLISHED");
    expect(args.where.status).not.toBe("DRAFT");
    expect(args.where.status).not.toBe("ARCHIVED");
  });

  it("n'ouvre aucun examen encore dans le futur", async () => {
    db.examFindMany.mockResolvedValue([] as never);
    db.examUpdateMany.mockResolvedValue({ count: 0 } as never);
    const res = await callCronWithSecret();
    expect(res.status).toBe(200);
    expect(auditCalls()).toHaveLength(0);
  });
});

describe("POST /api/internal/exams/open — idempotence", () => {
  it("un second passage sans rien à ouvrir répond 200 sans erreur", async () => {
    db.examFindMany.mockResolvedValue([] as never);
    db.examUpdateMany.mockResolvedValue({ count: 0 } as never);
    const res = await callCronWithSecret();
    expect(res.status).toBe(200);
  });

  it("deux passages consécutifs ne journalisent que la première bascule", async () => {
    db.examFindMany
      .mockResolvedValueOnce(DUE_EXAMS as never)
      .mockResolvedValueOnce([] as never);
    db.examUpdateMany
      .mockResolvedValueOnce({ count: 2 } as never)
      .mockResolvedValueOnce({ count: 0 } as never);

    const [first, second] = [await callCronWithSecret(), await callCronWithSecret()];
    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    expect(auditCalls()).toHaveLength(2);
  });

  it("un cron rejoué ne rejoue pas l'écriture (updateMany conditionnel)", async () => {
    await callCronWithSecret();
    await callCronWithSecret();
    for (const call of db.examUpdateMany.mock.calls) {
      const args = call[0] as { where: { status: string } };
      expect(args.where.status).toBe("SCHEDULED");
    }
  });
});

describe("POST /api/internal/exams/open — journalisation", () => {
  it("journalise chaque bascule (une entrée par examen)", async () => {
    await callCronWithSecret();
    const calls = auditCalls();
    expect(calls.length).toBeGreaterThanOrEqual(2);
    const serialized = JSON.stringify(calls);
    expect(serialized).toContain("exam-1");
    expect(serialized).toContain("exam-2");
  });

  it("le journal mentionne le passage SCHEDULED → PUBLISHED", async () => {
    await callCronWithSecret();
    const serialized = JSON.stringify(auditCalls());
    expect(serialized).toContain("SCHEDULED");
    expect(serialized).toContain("PUBLISHED");
  });
});

describe("POST /api/internal/exams/open — cache et confidentialité", () => {
  it("invalide le cache des examens", async () => {
    await callCronWithSecret();
    expect(deps.revalidateTag).toHaveBeenCalled();
    expect(deps.revalidateTag.mock.calls[0][0]).toBe("exams");
  });

  it("la réponse ne révèle aucun contenu d'examen", async () => {
    const res = await callCronWithSecret();
    const serialized = JSON.stringify(await res.json());
    for (const forbidden of [
      "description",
      "questions",
      "options",
      "passingScore",
      "totalPoints",
      "answers",
    ]) {
      expect(serialized).not.toContain(forbidden);
    }
  });

  it("la réponse n'expose que des compteurs", async () => {
    const res = await callCronWithSecret();
    const body = await res.json();
    const values = Object.values(body as Record<string, unknown>);
    for (const value of values) {
      expect(["number", "boolean"]).toContain(typeof value);
    }
  });
});
