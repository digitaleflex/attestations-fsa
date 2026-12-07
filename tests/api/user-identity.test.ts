import { vi, describe, it, expect, beforeEach } from "vitest";

const db = vi.hoisted(() => ({
  userFindUnique: vi.fn(),
  userUpdate: vi.fn(),
  storedObjectFindFirst: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    user: {
      findUnique: db.userFindUnique,
      update: db.userUpdate,
    },
    storedObject: { findFirst: db.storedObjectFindFirst },
  },
}));

const deps = vi.hoisted(() => ({
  getCurrentUser: vi.fn(),
  createAuditLog: vi.fn(),
  applyRateLimitByUser: vi.fn(),
}));

vi.mock("@/lib/auth", () => ({
  getCurrentUser: deps.getCurrentUser,
}));
vi.mock("@/lib/audit", () => ({ createAuditLog: deps.createAuditLog }));
vi.mock("@/lib/rate-limit", () => ({
  applyRateLimitByUser: deps.applyRateLimitByUser,
}));
vi.mock("@/lib/storage", () => ({
  getStorage: () => ({
    getSignedUrl: vi.fn(async (key: string) => `https://signed.test/${key}`),
    delete: vi.fn(async () => undefined),
  }),
}));
vi.mock("@/lib/storage/registry", () => ({
  requireOwnedObject: vi.fn(async (key: string) => ({
    key,
    purpose: "identity",
    checksum: "abc123",
  })),
  unregisterStoredObject: vi.fn(async () => undefined),
}));

import { GET, PATCH } from "../../app/api/user/identity/route";
import { makeRequest } from "../helpers/request";

const VALID_BODY = {
  addressStreet: "Rue 12, Godomey",
  addressCity: "Abomey-Calavi",
  addressCountry: "Bénin",
  identityDocType: "CNI",
  identityDocKey: "identites/abc123DEF456.jpg",
};

function callPatch(body: unknown) {
  return PATCH(makeRequest(body, { "x-forwarded-for": "1.2.3.4" }));
}

beforeEach(() => {
  vi.clearAllMocks();
  deps.getCurrentUser.mockResolvedValue({ id: "user-1" } as never);
  deps.createAuditLog.mockResolvedValue(undefined as never);
  deps.applyRateLimitByUser.mockResolvedValue({ allowed: true, response: null } as never);
  db.userFindUnique.mockResolvedValue({ identityStatus: "PENDING" } as never);
  db.storedObjectFindFirst.mockResolvedValue(null as never);
  db.userUpdate.mockResolvedValue({ identityStatus: "PENDING" } as never);
});

describe("GET /api/user/identity", () => {
  it("401 sans session", async () => {
    deps.getCurrentUser.mockResolvedValue(null as never);
    const res = await GET(makeRequest({}));
    expect(res.status).toBe(401);
  });

  it("200 avec canPassOfficial=false si PENDING", async () => {
    db.userFindUnique.mockResolvedValue({
      identityStatus: "PENDING",
      identityDocKey: "identites/abc123DEF456.jpg",
    } as never);
    const res = await GET(makeRequest({}));
    expect(res.status).toBe(200);
    const body = (await res.json()) as { canPassOfficial: boolean; previewUrl: string | null };
    expect(body.canPassOfficial).toBe(false);
    expect(body.previewUrl).toContain("identites/");
  });

  it("200 avec canPassOfficial=true si VERIFIED", async () => {
    db.userFindUnique.mockResolvedValue({ identityStatus: "VERIFIED" } as never);
    const res = await GET(makeRequest({}));
    const body = (await res.json()) as { canPassOfficial: boolean };
    expect(body.canPassOfficial).toBe(true);
  });
});

describe("PATCH /api/user/identity", () => {
  it("401 sans session", async () => {
    deps.getCurrentUser.mockResolvedValue(null as never);
    const res = await callPatch(VALID_BODY);
    expect(res.status).toBe(401);
  });

  it("429 si le quota dédié est épuisé, sans toucher la base", async () => {
    deps.applyRateLimitByUser.mockResolvedValue({
      allowed: false,
      response: new Response(JSON.stringify({ error: "Trop de requêtes" }), { status: 429 }),
    } as never);
    const res = await callPatch(VALID_BODY);
    expect(res.status).toBe(429);
    expect(db.userUpdate).not.toHaveBeenCalled();
  });

  it("400 si payload invalide", async () => {
    const res = await callPatch({ ...VALID_BODY, identityDocKey: "cv/xyz.pdf" });
    expect(res.status).toBe(400);
    expect(db.userUpdate).not.toHaveBeenCalled();
  });

  it("403 si identité déjà VERIFIED", async () => {
    db.userFindUnique.mockResolvedValue({ identityStatus: "VERIFIED" } as never);
    const res = await callPatch(VALID_BODY);
    expect(res.status).toBe(403);
    expect(db.userUpdate).not.toHaveBeenCalled();
  });

  it("409 si la même pièce est déjà liée à un autre dossier", async () => {
    db.storedObjectFindFirst.mockResolvedValue({ id: "o2", ownerUserId: "user-9" } as never);
    const res = await callPatch(VALID_BODY);
    expect(res.status).toBe(409);
    const body = (await res.json()) as { code: string };
    expect(body.code).toBe("IDENTITY_DUPLICATE");
    expect(db.userUpdate).not.toHaveBeenCalled();
  });

  it("200 dépose la pièce et journalise", async () => {
    const res = await callPatch(VALID_BODY);
    expect(res.status).toBe(200);
    // Quota dédié par utilisateur, jamais le seau `internship` partagé par IP.
    expect(deps.applyRateLimitByUser).toHaveBeenCalledWith(
      expect.anything(),
      "user-1",
      "identitySubmit",
    );
    expect(db.userUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: "user-1" } }),
    );
    expect(deps.createAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({ action: "IDENTITY_SUBMIT" }),
    );
  });
});
