import { vi, describe, it, expect, beforeEach } from "vitest";

const deps = vi.hoisted(() => ({ run: vi.fn(), verify: vi.fn() }));
vi.mock("@/lib/accounts/fsa-code-reminders", () => ({ runFsaCodeReminders: deps.run }));
vi.mock("@/lib/accounts/email-verification-reminders", () => ({ runEmailVerificationReminders: deps.verify }));

import { POST, GET } from "../../app/api/internal/fsa-code-reminders/route";

const SECRET = "cron-secret-0123456789abcdef";
const call = (headers: Record<string, string> = {}, qs = "") =>
  POST(new Request(`http://localhost/api/internal/fsa-code-reminders${qs}`, { method: "POST", headers }));

beforeEach(() => {
  vi.clearAllMocks();
  process.env.CRON_SECRET = SECRET;
  deps.run.mockResolvedValue({ dryRun: false, initial: 1, reminders: 2, failed: 0, now: "x" });
  deps.verify.mockResolvedValue({ dryRun: false, sent: 3, failed: 0 });
});

describe("POST /api/internal/fsa-code-reminders", () => {
  it("401 sans secret, sans rien exécuter", async () => {
    const res = await call();
    expect(res.status).toBe(401);
    expect(deps.run).not.toHaveBeenCalled();
  });

  it("401 avec un mauvais secret", async () => {
    expect((await call({ authorization: "Bearer mauvais-secret-0123456789" })).status).toBe(401);
    expect(deps.run).not.toHaveBeenCalled();
  });

  it("200 avec le bon secret : uniquement des compteurs", async () => {
    const res = await call({ authorization: `Bearer ${SECRET}` });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(Object.keys(body).sort()).toEqual(["dryRun", "failed", "initial", "now", "reminders", "verification"]);
    expect(body.verification).toEqual({ dryRun: false, sent: 3, failed: 0 });
    expect(JSON.stringify(body)).not.toMatch(/@|FSA-/);
    expect(deps.run).toHaveBeenCalledWith({ dryRun: false });
    expect(deps.verify).toHaveBeenCalledWith({ dryRun: false });
  });

  it("dryRun=true est transmis", async () => {
    await call({ authorization: `Bearer ${SECRET}` }, "?dryRun=true");
    expect(deps.run).toHaveBeenCalledWith({ dryRun: true });
    expect(deps.verify).toHaveBeenCalledWith({ dryRun: true });
  });

  it("500 générique si l'exécution échoue (aucun détail)", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    deps.run.mockRejectedValue(new Error("secret interne"));
    const res = await call({ authorization: `Bearer ${SECRET}` });
    expect(res.status).toBe(500);
    expect(JSON.stringify(await res.json())).not.toContain("secret interne");
  });

  it("GET refusé (405)", async () => {
    expect((await GET()).status).toBe(405);
  });
});
