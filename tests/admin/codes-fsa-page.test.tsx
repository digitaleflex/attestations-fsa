import { vi, describe, it, expect } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

const data = vi.hoisted(() => ({ overview: vi.fn() }));
vi.mock("@/lib/admin/fsa-overview", () => ({ getFsaOverview: data.overview }));

import Page from "../../app/admin/codes-fsa/page";

const base = {
  generatedAt: new Date("2026-11-29T10:00:00Z"),
  totals: { candidates: 20, verified: 15, unverified: 5, withCode: 10, codeSent: 6, codeUsed: 2, withAttestation: 4 },
  codes: { awaitingFirstEmail: 3, inReminders: 4, exhausted: 1, maxReminders: 6 },
  verification: { inReminders: 2, exhausted: 1, neverReminded: 2, maxReminders: 4 },
  nextRun: { at: new Date("2026-11-30T08:00:00Z"), firstCodes: 3, codeReminders: 1, verification: 2 },
  attention: {
    unverified: [{ id: "u1", name: "Alice", email: "alice@example.com", since: new Date("2026-11-20"), remindersSent: 2, lastReminderAt: null, emailVerified: false }],
    codes: [{ id: "u2", name: "Bob", email: "bob@example.com", since: null, remindersSent: 0, lastReminderAt: null, emailVerified: false }],
  },
  seals: { available: true, checked: 5, mismatching: 0, stageMismatching: 0 },
};

async function html(over: Record<string, unknown> = {}) {
  data.overview.mockResolvedValue({ ...base, ...over });
  return renderToStaticMarkup(await Page());
}

describe("page /admin/codes-fsa", () => {
  it("affiche l'entonnoir, le prochain envoi et les comptes à suivre", async () => {
    const out = await html();
    expect(out).toContain("Codes FSA et rappels");
    expect(out).toContain("Parcours des candidats");
    expect(out).toContain('role="progressbar"');
    expect(out).toContain("Prochain envoi automatique");
    expect(out).toContain("Alice");
    expect(out).toContain("/admin/users/u1");
    expect(out).toContain("E-mail non confirmé");
    expect(out).toContain("Pas encore");
    expect(out).toContain("2 / 4");
  });

  it("n'expose jamais un code personnel", async () => {
    expect(await html()).not.toMatch(/FSA-\d{4}-M\d{2}-\d{5}-[0-9a-f]{5}/);
  });

  it("un comptage inconnu s'affiche « indisponible », pas 0", async () => {
    const out = await html({ totals: { ...base.totals, candidates: null }, nextRun: { ...base.nextRun, firstCodes: null } });
    expect(out).toContain("Candidats inscrits : indisponible");
    expect(out).toContain("Premiers envois du code : indisponible");
  });

  it("listes indisponibles : message, pas de tableau vide trompeur", async () => {
    const out = await html({ attention: { unverified: null, codes: null } });
    expect(out).toContain("Liste indisponible");
  });

  it("sceaux en écart : alerte et marche à suivre", async () => {
    const out = await html({ seals: { available: true, checked: 5, mismatching: 2, stageMismatching: 2 } });
    expect(out).toContain("2 attestation(s) sur 5");
    expect(out).toContain("dont 2 de stage");
    expect(out).toContain("reseal-stage-attestations");
  });

  it("sceaux indisponibles : jamais présentés comme valides", async () => {
    const out = await html({ seals: { available: false, checked: 0, mismatching: 0, stageMismatching: 0 } });
    expect(out).toContain("Contrôle indisponible");
    expect(out).not.toContain("toutes valides");
  });

  it("aucun compte à suivre", async () => {
    const out = await html({ attention: { unverified: [], codes: [] } });
    expect(out).toContain("Aucun compte à suivre.");
  });
});
