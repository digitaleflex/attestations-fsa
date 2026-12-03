import { vi, describe, it, expect, beforeEach } from "vitest";

const db = vi.hoisted(() => ({
  userFindUnique: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: { user: { findUnique: db.userFindUnique } },
}));

const deps = vi.hoisted(() => ({
  getCurrentUser: vi.fn(),
  getSignedUrl: vi.fn(),
}));

vi.mock("@/lib/auth", () => ({ getCurrentUser: deps.getCurrentUser }));
vi.mock("@/lib/storage", () => ({
  getStorage: () => ({ getSignedUrl: deps.getSignedUrl }),
  MAX_READ_URL_TTL_SECONDS: 300,
  normalizeReadUrlTtl: (seconds?: number | null) =>
    seconds == null || !Number.isFinite(seconds) || seconds <= 0 ? 60 : Math.min(Math.floor(seconds), 300),
}));

import { GET } from "../../app/api/user/avatar/image/route";

const request = new Request("http://localhost/api/user/avatar/image?v=1");

beforeEach(() => {
  vi.clearAllMocks();
  deps.getCurrentUser.mockResolvedValue({ id: "user-1" } as never);
  deps.getSignedUrl.mockResolvedValue("https://signed.test/avatars/x.jpg");
  db.userFindUnique.mockResolvedValue({ avatarKey: "avatars/x.jpg" } as never);
});

describe("GET /api/user/avatar/image", () => {
  it("401 sans session", async () => {
    deps.getCurrentUser.mockResolvedValue(null as never);
    const res = await GET(request);
    expect(res.status).toBe(401);
    expect(deps.getSignedUrl).not.toHaveBeenCalled();
  });

  it("404 sans photo enregistrée", async () => {
    db.userFindUnique.mockResolvedValue({ avatarKey: null } as never);
    const res = await GET(request);
    expect(res.status).toBe(404);
    expect(deps.getSignedUrl).not.toHaveBeenCalled();
  });

  it("redirige vers une URL signée fraîche avec un TTL de 300 s", async () => {
    const res = await GET(request);
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toBe("https://signed.test/avatars/x.jpg");
    expect(deps.getSignedUrl).toHaveBeenCalledWith("avatars/x.jpg", 300);
    expect(res.headers.get("cache-control")).toBe("private, no-store, max-age=0");
    expect(res.headers.get("referrer-policy")).toBe("no-referrer");
  });

  it("500 si la signature échoue", async () => {
    deps.getSignedUrl.mockRejectedValue(new Error("R2 indisponible"));
    const res = await GET(request);
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: "Photo indisponible" });
  });

  it("ne lit que la photo du candidat connecté", async () => {
    await GET(request);
    expect(db.userFindUnique).toHaveBeenCalledWith({
      where: { id: "user-1" },
      select: { avatarKey: true },
    });
  });
});
