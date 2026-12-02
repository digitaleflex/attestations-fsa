import { vi, describe, it, expect, beforeEach } from "vitest";

const db = vi.hoisted(() => ({
  userFindUnique: vi.fn(),
  userUpdate: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    user: {
      findUnique: db.userFindUnique,
      update: db.userUpdate,
    },
  },
}));

const deps = vi.hoisted(() => ({
  getCurrentUser: vi.fn(),
  createAuditLog: vi.fn(),
}));

vi.mock("@/lib/auth", () => ({
  getCurrentUser: deps.getCurrentUser,
}));
vi.mock("@/lib/audit", () => ({ createAuditLog: deps.createAuditLog }));
vi.mock("@/lib/rate-limit", () => ({
  applyRateLimit: vi.fn(async () => ({ allowed: true, response: null })),
}));

const storage = vi.hoisted(() => ({
  getSignedUrl: vi.fn(async (key: string) => `https://signed.test/${key}`),
  delete: vi.fn(async () => undefined),
}));

vi.mock("@/lib/storage", () => ({
  getStorage: () => storage,
}));

const registry = vi.hoisted(() => ({
  requireOwnedObject: vi.fn(async (key: string) => ({ key, purpose: "avatar", checksum: "zz" })),
  unregisterStoredObject: vi.fn(async () => undefined),
}));

vi.mock("@/lib/storage/registry", () => registry);

import { GET, PATCH, DELETE } from "../../app/api/user/avatar/route";
import { makeRequest } from "../helpers/request";

function callPatch(body: unknown) {
  return PATCH(makeRequest(body, { "x-forwarded-for": "1.2.3.4" }));
}

beforeEach(() => {
  vi.clearAllMocks();
  deps.getCurrentUser.mockResolvedValue({ id: "user-1" } as never);
  deps.createAuditLog.mockResolvedValue(undefined as never);
  db.userFindUnique.mockResolvedValue({ avatarKey: null } as never);
  db.userUpdate.mockResolvedValue({ avatarKey: "avatars/x.jpg" } as never);
});

describe("GET /api/user/avatar", () => {
  it("401 sans session", async () => {
    deps.getCurrentUser.mockResolvedValue(null as never);
    expect((await GET(makeRequest({}))).status).toBe(401);
  });

  it("200 sans photo → avatarUrl null", async () => {
    const res = await GET(makeRequest({}));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ avatarKey: null, avatarUrl: null });
  });

  it("200 avec URL signée courte si photo", async () => {
    db.userFindUnique.mockResolvedValue({ avatarKey: "avatars/x.jpg" } as never);
    const res = await GET(makeRequest({}));
    const body = (await res.json()) as { avatarUrl: string };
    expect(res.status).toBe(200);
    expect(body.avatarUrl).toContain("avatars/x.jpg");
  });
});

describe("PATCH /api/user/avatar", () => {
  it("400 si clé hors préfixe avatars/", async () => {
    const res = await callPatch({ avatarKey: "cv/x.pdf" });
    expect(res.status).toBe(400);
    expect(db.userUpdate).not.toHaveBeenCalled();
  });

  it("400 si usage inattendu (pas avatar)", async () => {
    registry.requireOwnedObject.mockResolvedValueOnce({ key: "k", purpose: "cv", checksum: "z" } as never);
    const res = await callPatch({ avatarKey: "avatars/x.jpg" });
    expect(res.status).toBe(400);
  });

  it("200 met à jour, journalise AVATAR_UPDATED et nettoie l'ancienne", async () => {
    db.userFindUnique.mockResolvedValue({ avatarKey: "avatars/old.jpg" } as never);
    const res = await callPatch({ avatarKey: "avatars/new.jpg" });
    expect(res.status).toBe(200);
    expect(deps.createAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({ action: "AVATAR_UPDATED" }),
    );
    expect(storage.delete).toHaveBeenCalledWith("avatars/old.jpg");
  });
});

describe("DELETE /api/user/avatar", () => {
  it("200 supprime et journalise AVATAR_DELETED", async () => {
    db.userFindUnique.mockResolvedValue({ avatarKey: "avatars/x.jpg" } as never);
    const res = await DELETE(makeRequest({}));
    expect(res.status).toBe(200);
    expect(deps.createAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({ action: "AVATAR_DELETED" }),
    );
    expect(storage.delete).toHaveBeenCalledWith("avatars/x.jpg");
  });
});
