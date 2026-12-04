// #476 — le candidat consulte uniquement l'état de SES sessions.
import { vi, describe, it, expect, beforeEach } from "vitest";

const db = vi.hoisted(() => ({ auditLogFindFirst: vi.fn() }));
vi.mock("@/lib/prisma", () => ({
  prisma: { auditLog: { findFirst: db.auditLogFindFirst } },
}));
const deps = vi.hoisted(() => ({ getCurrentUser: vi.fn() }));
vi.mock("@/lib/auth", () => ({ getCurrentUser: deps.getCurrentUser }));

import { GET } from "../../app/api/user/attestations/issue-state/route";

function call(sessionId?: string) {
  const url = sessionId
    ? `http://localhost/api/user/attestations/issue-state?sessionId=${sessionId}`
    : "http://localhost/api/user/attestations/issue-state";
  return GET(new Request(url));
}

beforeEach(() => {
  vi.clearAllMocks();
  deps.getCurrentUser.mockResolvedValue({ id: "user-1" } as never);
  db.auditLogFindFirst.mockResolvedValue({
    timestamp: new Date("2026-01-02T12:00:00Z"),
    newValue: {
      state: "PENDING_RETRY",
      reason: "PDF_STORAGE_FAILED",
      retryable: true,
      error: "s3://private/key.pem",
    },
  } as never);
});

describe("GET /api/user/attestations/issue-state (#476)", () => {
  it("401 sans session candidat", async () => {
    deps.getCurrentUser.mockResolvedValue(null as never);
    expect((await call("session-1")).status).toBe(401);
  });

  it("400 sans sessionId", async () => {
    expect((await call()).status).toBe(400);
  });

  it("404 sans état journalisé", async () => {
    db.auditLogFindFirst.mockResolvedValue(null);
    expect((await call("session-1")).status).toBe(404);
  });

  it("renvoie l'état stable, jamais le détail technique, et borne la requête au candidat", async () => {
    const res = await call("session-1");
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body).toMatchObject({
      sessionId: "session-1",
      state: "PENDING_RETRY",
      reason: "PDF_STORAGE_FAILED",
      retryable: true,
    });
    expect(JSON.stringify(body)).not.toContain("key.pem");
    expect(db.auditLogFindFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          userId: "user-1",
          resourceId: "session-1",
          action: "ATTESTATION_ISSUE_STATE",
        },
      }),
    );
  });
});
