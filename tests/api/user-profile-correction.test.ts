import { vi, describe, it, expect, beforeEach } from "vitest";

const db = vi.hoisted(() => ({
  userFindUnique: vi.fn(),
  reclamationCreate: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    user: { findUnique: db.userFindUnique },
    reclamation: { create: db.reclamationCreate },
  },
}));

const authDeps = vi.hoisted(() => ({ getCurrentUser: vi.fn() }));
vi.mock("@/lib/auth", () => ({ getCurrentUser: authDeps.getCurrentUser }));

import { POST } from "../../app/api/user/profile/correction/route";
import { makeRequest } from "../helpers/request";

function callPost(body: unknown) {
  return POST(makeRequest(body));
}

beforeEach(() => {
  vi.clearAllMocks();
  authDeps.getCurrentUser.mockResolvedValue({ id: "user-1" } as never);
  db.userFindUnique.mockResolvedValue({
    name: "Alice Martin",
    birthDate: new Date(1990, 0, 1, 12),
    birthPlace: "Douala",
  } as never);
  db.reclamationCreate.mockImplementation(async ({ data }: any) => ({ id: "rec-1", ...data }));
});

describe("POST /api/user/profile/correction", () => {
  it("401 si non authentifié", async () => {
    authDeps.getCurrentUser.mockResolvedValue(null as never);
    const res = await callPost({ field: "fullName", newValue: "Alice Martin" });
    expect(res.status).toBe(401);
  });

  it("400 si le champ n'est pas un champ d'identité pris en charge", async () => {
    const res = await callPost({ field: "email", newValue: "x@y.fr" });
    expect(res.status).toBe(400);
    expect(db.reclamationCreate).not.toHaveBeenCalled();
  });

  it("400 si la date de naissance est invalide", async () => {
    const res = await callPost({ field: "birthDate", newValue: "31/02/1990" });
    expect(res.status).toBe(400);
    expect(db.reclamationCreate).not.toHaveBeenCalled();
  });

  it("enregistre l'ancienne valeur lue en base et la nouvelle valeur", async () => {
    const res = await callPost({ field: "fullName", newValue: "  Alice N. Martin  " });
    expect(res.status).toBe(200);
    expect(db.reclamationCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          userId: "user-1",
          type: "CORRECTION",
          field: "fullName",
          oldValue: "Alice Martin",
          newValue: "Alice N. Martin",
          status: "PENDING",
        }),
      }),
    );
  });

  it("convertit la date française en ISO pour l'application côté admin", async () => {
    const res = await callPost({ field: "birthDate", newValue: "25/12/1990" });
    expect(res.status).toBe(200);
    expect(db.reclamationCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          oldValue: "1990-01-01",
          newValue: "1990-12-25",
        }),
      }),
    );
  });
});
