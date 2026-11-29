import { vi, describe, it, expect, beforeEach } from "vitest";

const deps = vi.hoisted(() => ({ reseal: vi.fn(), backfill: vi.fn() }));
vi.mock("@/lib/attestations/reseal-stage", async () => {
  const actual = await vi.importActual<typeof import("@/lib/attestations/reseal-stage")>("@/lib/attestations/reseal-stage");
  return { ...actual, resealStageAttestations: deps.reseal };
});
vi.mock("@/lib/accounts/backfill-fsa-codes", () => ({ backfillUserFsaCodes: deps.backfill }));

import { POST as resealPOST, GET as resealGET } from "../../app/api/internal/reseal-stage-attestations/route";
import { POST as backfillPOST, GET as backfillGET } from "../../app/api/internal/fsa-code-backfill/route";
import { ResealError } from "@/lib/attestations/reseal-stage";

const SECRET = "cron-secret-0123456789abcdef";
const auth = { authorization: `Bearer ${SECRET}` };
const req = (path: string, headers: Record<string, string> = {}, body?: string) =>
  new Request(`http://localhost${path}`, { method: "POST", headers, body });

beforeEach(() => {
  vi.clearAllMocks();
  process.env.CRON_SECRET = SECRET;
  deps.reseal.mockResolvedValue({ dryRun: true, checked: 2, mismatching: [], resealed: [], skipped: [] });
  deps.backfill.mockResolvedValue({ dryRun: true, eligible: 1, assigned: 0, failed: 0 });
});

describe("POST /api/internal/reseal-stage-attestations", () => {
  const path = "/api/internal/reseal-stage-attestations";
  it("401 sans secret, sans rien exécuter", async () => {
    expect((await resealPOST(req(path))).status).toBe(401);
    expect(deps.reseal).not.toHaveBeenCalled();
  });
  it("simulation par défaut (corps vide)", async () => {
    expect((await resealPOST(req(path, auth))).status).toBe(200);
    expect(deps.reseal).toHaveBeenCalledWith({ apply: false, codes: undefined });
  });
  it("transmet apply et codes", async () => {
    await resealPOST(req(path, auth, JSON.stringify({ apply: true, codes: ["FSA-2026-M01-00002-bbbbb"] })));
    expect(deps.reseal).toHaveBeenCalledWith({ apply: true, codes: ["FSA-2026-M01-00002-bbbbb"] });
  });
  it("seul `apply: true` (booléen) applique", async () => {
    await resealPOST(req(path, auth, JSON.stringify({ apply: "true" })));
    expect(deps.reseal).toHaveBeenCalledWith({ apply: false, codes: undefined });
  });
  it("400 si le JSON ou les codes sont invalides", async () => {
    expect((await resealPOST(req(path, auth, "{pas json"))).status).toBe(400);
    expect((await resealPOST(req(path, auth, JSON.stringify({ codes: [1, 2] })))).status).toBe(400);
    expect(deps.reseal).not.toHaveBeenCalled();
  });
  it("traduit les refus métier sans fuite", async () => {
    deps.reseal.mockRejectedValue(new ResealError("CODES_REQUIRED", "Listez les codes."));
    const res = await resealPOST(req(path, auth, JSON.stringify({ apply: true })));
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ message: "Listez les codes.", code: "CODES_REQUIRED" });
  });
  it("503 si la clé de scellement manque", async () => {
    deps.reseal.mockRejectedValue(new ResealError("SEAL_KEY_MISSING", "x"));
    expect((await resealPOST(req(path, auth))).status).toBe(503);
  });
  it("500 générique sur erreur inattendue", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    deps.reseal.mockRejectedValue(new Error("détail interne"));
    const res = await resealPOST(req(path, auth));
    expect(res.status).toBe(500);
    expect(JSON.stringify(await res.json())).not.toContain("détail interne");
  });
  it("GET refusé", async () => {
    expect((await resealGET()).status).toBe(405);
  });
});

describe("POST /api/internal/fsa-code-backfill", () => {
  const path = "/api/internal/fsa-code-backfill";
  it("401 sans secret", async () => {
    expect((await backfillPOST(req(path))).status).toBe(401);
    expect(deps.backfill).not.toHaveBeenCalled();
  });
  it("simulation par défaut, apply=true pour appliquer", async () => {
    await backfillPOST(req(path, auth));
    expect(deps.backfill).toHaveBeenLastCalledWith({ apply: false });
    await backfillPOST(req(`${path}?apply=true`, auth));
    expect(deps.backfill).toHaveBeenLastCalledWith({ apply: true });
  });
  it("500 générique, GET refusé", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    deps.backfill.mockRejectedValue(new Error("interne"));
    expect((await backfillPOST(req(path, auth))).status).toBe(500);
    expect((await backfillGET()).status).toBe(405);
  });
});
