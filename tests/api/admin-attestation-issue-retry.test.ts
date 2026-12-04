// #476 — reprise idempotente sécurisée : admin uniquement, jamais de doublon
// ni de réécriture d'un document déjà émis, journal d'état + journal d'action.
import { vi, describe, it, expect, beforeEach } from "vitest";

const db = vi.hoisted(() => ({
  sessionFindUnique: vi.fn(),
  attestationFindFirst: vi.fn(),
}));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    examSession: { findUnique: db.sessionFindUnique },
    attestation: { findFirst: db.attestationFindFirst },
  },
}));

const deps = vi.hoisted(() => ({
  getAdminUser: vi.fn(),
  createAuditLog: vi.fn(),
  issueExamAttestation: vi.fn(),
  createNotification: vi.fn(),
  notifyAllAdmins: vi.fn(),
}));
vi.mock("@/lib/auth", () => ({ getAdminUser: deps.getAdminUser }));
vi.mock("@/lib/audit", () => ({ createAuditLog: deps.createAuditLog }));
vi.mock("@/lib/attestations/issue", () => ({
  issueExamAttestation: deps.issueExamAttestation,
}));
vi.mock("@/lib/notifications", () => ({
  createNotification: deps.createNotification,
  notifyAllAdmins: deps.notifyAllAdmins,
}));

import { POST } from "../../app/api/admin/attestations/issue-retry/route";

function call(body: unknown = { sessionId: "session-1" }) {
  return POST(
    new Request("http://localhost/api/admin/attestations/issue-retry", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }),
  );
}

function session(overrides: Record<string, unknown> = {}) {
  return {
    id: "session-1",
    userId: "user-1",
    status: "GRADED",
    submittedAt: new Date("2026-01-01T11:00:00Z"),
    finalScore: 88,
    exam: { type: "OFFICIAL", passingScore: 65 },
    candidate: { identityStatus: "VERIFIED" },
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  deps.getAdminUser.mockResolvedValue({ id: "admin-1" } as never);
  deps.createAuditLog.mockResolvedValue(undefined as never);
  deps.issueExamAttestation.mockResolvedValue({
    created: true,
    reason: "ISSUED",
  } as never);
  db.sessionFindUnique.mockResolvedValue(session());
  db.attestationFindFirst.mockResolvedValue(null);
});

describe("POST /api/admin/attestations/issue-retry (#476)", () => {
  it("401 pour un non-admin, sans aucune reprise", async () => {
    deps.getAdminUser.mockResolvedValue(null as never);
    const res = await call();
    expect(res.status).toBe(401);
    expect(deps.issueExamAttestation).not.toHaveBeenCalled();
  });

  it("400 si sessionId manquant", async () => {
    const res = await call({});
    expect(res.status).toBe(400);
    expect(deps.issueExamAttestation).not.toHaveBeenCalled();
  });

  it("rejoue une session éligible et journalise l'état + l'action admin", async () => {
    const res = await call();
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body).toMatchObject({
      state: "ISSUED",
      reason: "ISSUED",
      created: true,
      alreadyIssued: false,
    });
    expect(deps.issueExamAttestation).toHaveBeenCalledWith("session-1");
    expect(deps.createAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "ATTESTATION_ISSUE_STATE",
        userId: "user-1",
        newValue: expect.objectContaining({
          origin: "ADMIN",
          state: "ISSUED",
          actorId: "admin-1",
        }),
      }),
    );
    expect(deps.createAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "ATTESTATION_ISSUE_RETRY",
        userId: "admin-1",
        resourceId: "session-1",
      }),
    );
  });

  it("attestation déjà émise : aucun appel au hub, aucun code dupliqué", async () => {
    db.attestationFindFirst.mockResolvedValue({
      id: "att-1",
      code: "FSA-2026-M01-00001-abcde",
      deletedAt: null,
    } as never);

    const res = await call();
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body).toMatchObject({ state: "UP_TO_DATE", alreadyIssued: true, created: false });
    expect(deps.issueExamAttestation).not.toHaveBeenCalled();
  });

  it("échec technique : 503 avec raison stable, sans message interne", async () => {
    deps.issueExamAttestation.mockResolvedValue({
      created: false,
      reason: "SEAL_KEY_MISSING",
      error: "clé /srv/secrets/key.pem indisponible",
    } as never);

    const res = await call();
    const body = await res.json();

    expect(res.status).toBe(503);
    expect(body.reason).toBe("SEAL_KEY_MISSING");
    expect(JSON.stringify(body)).not.toContain("key.pem");
    expect(deps.createAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "ATTESTATION_ISSUE_STATE",
        newValue: expect.objectContaining({
          state: "PENDING_RETRY",
          reason: "SEAL_KEY_MISSING",
          retryable: true,
        }),
      }),
    );
  });

  it("identité non vérifiée : refus métier, aucune émission", async () => {
    db.sessionFindUnique.mockResolvedValue(
      session({ candidate: { identityStatus: "PENDING" } }),
    );

    const res = await call();
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body).toMatchObject({ state: "WAITING_IDENTITY", created: false });
    expect(deps.issueExamAttestation).not.toHaveBeenCalled();
  });

  it("session non GRADED : non admissible, aucune émission", async () => {
    db.sessionFindUnique.mockResolvedValue(session({ status: "PENDING_REVIEW" }));

    const res = await call();
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.state).toBe("NOT_ELIGIBLE");
    expect(deps.issueExamAttestation).not.toHaveBeenCalled();
  });
});
