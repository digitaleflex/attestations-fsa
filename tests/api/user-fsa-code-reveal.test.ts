import { vi, describe, it, expect, beforeEach } from "vitest";

const deps = vi.hoisted(() => ({
  userFindUnique: vi.fn(),
  getCurrentUser: vi.fn(),
  createAuditLog: vi.fn(),
  applyRateLimitByUser: vi.fn(),
  getClientIp: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: { user: { findUnique: deps.userFindUnique } },
}));
vi.mock("@/lib/auth", () => ({ getCurrentUser: deps.getCurrentUser }));
vi.mock("@/lib/audit", () => ({ createAuditLog: deps.createAuditLog }));
vi.mock("@/lib/rate-limit", () => ({
  applyRateLimitByUser: deps.applyRateLimitByUser,
  getClientIp: deps.getClientIp,
}));

import { POST } from "../../app/api/user/fsa-code/reveal/route";
import { makeRequest } from "../helpers/request";

const CODE = "FSA-2026-M11-00042-f0f9a";

function call() {
  return POST(makeRequest({}));
}

beforeEach(() => {
  vi.clearAllMocks();
  deps.getCurrentUser.mockResolvedValue({ id: "user-1" });
  deps.applyRateLimitByUser.mockResolvedValue({ allowed: true, headers: {} });
  deps.getClientIp.mockReturnValue("127.0.0.1");
  deps.userFindUnique.mockResolvedValue({ fsaCode: CODE });
  deps.createAuditLog.mockResolvedValue(undefined);
});

describe("POST /api/user/fsa-code/reveal", () => {
  it("401 sans session", async () => {
    deps.getCurrentUser.mockResolvedValue(null);
    const res = await call();
    expect(res.status).toBe(401);
    expect(deps.userFindUnique).not.toHaveBeenCalled();
  });

  it("ne renvoie le code qu'au titulaire, avec une trace sans valeur", async () => {
    const res = await call();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ fsaCode: CODE });
    expect(deps.createAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: "user-1",
        action: "FSA_CODE_REVEALED",
        resource: "User",
        resourceId: "user-1",
        ipAddress: "127.0.0.1",
      }),
    );
    expect(JSON.stringify(deps.createAuditLog.mock.calls)).not.toContain(CODE);
  });

  it("404 si aucun code n'est attribué", async () => {
    deps.userFindUnique.mockResolvedValue({ fsaCode: null });
    const res = await call();
    expect(res.status).toBe(404);
    expect(deps.createAuditLog).not.toHaveBeenCalled();
  });

  it("respecte le quota avant tout accès au code", async () => {
    deps.applyRateLimitByUser.mockResolvedValue({
      allowed: false,
      response: new Response(JSON.stringify({ error: "Trop de requêtes" }), { status: 429 }),
    });
    const res = await call();
    expect(res.status).toBe(429);
    expect(deps.userFindUnique).not.toHaveBeenCalled();
  });
});
