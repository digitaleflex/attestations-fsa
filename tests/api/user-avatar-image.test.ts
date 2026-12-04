import { vi, describe, it, expect, beforeEach } from "vitest";

const db = vi.hoisted(() => ({
  userFindUnique: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: { user: { findUnique: db.userFindUnique } },
}));

const deps = vi.hoisted(() => ({
  getCurrentUser: vi.fn(),
  get: vi.fn(),
  getSignedUrl: vi.fn(),
}));

vi.mock("@/lib/auth", () => ({ getCurrentUser: deps.getCurrentUser }));
vi.mock("@/lib/storage", () => ({
  getStorage: () => ({ get: deps.get, getSignedUrl: deps.getSignedUrl }),
}));

import { GET } from "../../app/api/user/avatar/image/route";

const request = new Request("http://localhost/api/user/avatar/image?v=1");

beforeEach(() => {
  vi.clearAllMocks();
  deps.getCurrentUser.mockResolvedValue({ id: "user-1" } as never);
  deps.get.mockResolvedValue(Buffer.from([0x89, 0x50, 0x4e, 0x47]));
  db.userFindUnique.mockResolvedValue({ avatarKey: "avatars/x.png" } as never);
});

describe("GET /api/user/avatar/image", () => {
  it("401 sans session", async () => {
    deps.getCurrentUser.mockResolvedValue(null as never);
    const res = await GET(request);
    expect(res.status).toBe(401);
    expect(deps.get).not.toHaveBeenCalled();
  });

  it("404 sans photo enregistrée", async () => {
    db.userFindUnique.mockResolvedValue({ avatarKey: null } as never);
    const res = await GET(request);
    expect(res.status).toBe(404);
    expect(deps.get).not.toHaveBeenCalled();
  });

  it("sert les octets depuis l'application, sans URL signée ni redirection", async () => {
    const res = await GET(request);
    expect(res.status).toBe(200);
    expect(deps.get).toHaveBeenCalledWith("avatars/x.png");
    expect(deps.getSignedUrl).not.toHaveBeenCalled();
    expect(res.headers.get("location")).toBeNull();
    expect(res.headers.get("content-type")).toBe("image/png");
    expect(res.headers.get("cache-control")).toBe("private, no-store, max-age=0");
    expect(res.headers.get("referrer-policy")).toBe("no-referrer");
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    expect(Buffer.from(await res.arrayBuffer())).toEqual(Buffer.from([0x89, 0x50, 0x4e, 0x47]));
  });

  it("reconnaît jpg et webp d'après la clé", async () => {
    for (const [key, expected] of [
      ["avatars/x.jpg", "image/jpeg"],
      ["avatars/x.webp", "image/webp"],
    ] as const) {
      db.userFindUnique.mockResolvedValueOnce({ avatarKey: key } as never);
      const res = await GET(request);
      expect(res.headers.get("content-type")).toBe(expected);
    }
  });

  it("500 si la lecture échoue", async () => {
    deps.get.mockRejectedValue(new Error("R2 indisponible"));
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
