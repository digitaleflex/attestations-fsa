/**
 * Issue #489 — le cache public des formations est invalidé après chaque
 * mutation réussie (POST/PATCH/DELETE), jamais sur échec, 400 ou 401.
 */
import { describe, it, expect, beforeEach, vi } from "vitest";

const db = vi.hoisted(() => ({
  formationCreate: vi.fn(async (args: { data: Record<string, unknown> }) => ({ id: "f-new", ...args.data })),
  formationUpdate: vi.fn(async (args: { data: Record<string, unknown> }) => ({ id: "f-1", ...args.data })),
  formationDelete: vi.fn(async () => ({ id: "f-1" })),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    formation: {
      create: db.formationCreate,
      update: db.formationUpdate,
      delete: db.formationDelete,
    },
  },
}));

const deps = vi.hoisted(() => ({
  getAdminUser: vi.fn(),
  revalidateTag: vi.fn(),
}));

vi.mock("@/lib/auth", () => ({ getAdminUser: deps.getAdminUser }));
vi.mock("next/cache", () => ({ revalidateTag: deps.revalidateTag }));

import { POST as createFormation } from "../../app/api/formations/route";
import {
  PATCH as updateFormation,
  DELETE as deleteFormation,
} from "../../app/api/formations/[id]/route";

const validBody = {
  name: "Pisciculture",
  category: "Formation",
  description: "Élevage",
  skills: ["eau"],
};

function jsonRequest(body: unknown) {
  return new Request("http://localhost/api/formations", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  deps.getAdminUser.mockResolvedValue({ id: "admin-1" } as never);
});

describe("invalidation du cache formations (#489)", () => {
  it("POST valide → 201 + revalidateTag(formations)", async () => {
    const res = await createFormation(jsonRequest(validBody) as never);
    expect(res.status).toBe(201);
    expect(deps.revalidateTag).toHaveBeenCalledTimes(1);
    expect(deps.revalidateTag).toHaveBeenCalledWith("formations", { expire: 0 });
  });

  it("POST invalide → 400 sans invalidation", async () => {
    const res = await createFormation(jsonRequest({ name: "" }) as never);
    expect(res.status).toBe(400);
    expect(deps.revalidateTag).not.toHaveBeenCalled();
  });

  it("POST non authentifié → 401 sans invalidation", async () => {
    deps.getAdminUser.mockResolvedValue(null as never);
    const res = await createFormation(jsonRequest(validBody) as never);
    expect(res.status).toBe(401);
    expect(deps.revalidateTag).not.toHaveBeenCalled();
  });

  it("PATCH valide → revalidateTag(formations)", async () => {
    const res = await updateFormation(
      jsonRequest({ name: "Renommée" }) as never,
      { params: Promise.resolve({ id: "f-1" }) },
    );
    expect(res.status).toBe(200);
    expect(deps.revalidateTag).toHaveBeenCalledWith("formations", { expire: 0 });
  });

  it("DELETE → revalidateTag(formations)", async () => {
    const res = await deleteFormation(new Request("http://localhost/api/formations/f-1", {
      method: "DELETE",
    }) as never, { params: Promise.resolve({ id: "f-1" }) });
    expect(res.status).toBe(200);
    expect(deps.revalidateTag).toHaveBeenCalledWith("formations", { expire: 0 });
  });
});
