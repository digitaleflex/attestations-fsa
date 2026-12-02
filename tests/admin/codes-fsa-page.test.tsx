import { vi, describe, it, expect } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import React from "react";

const data = vi.hoisted(() => ({ overview: vi.fn() as any }));
vi.mock("@/lib/api-client", () => ({ apiFetch: (...args: any[]) => data.overview(...args) }));
vi.mock("@tanstack/react-query", () => ({
  useQueryClient: () => ({ invalidateQueries: vi.fn() }),
  useQuery: (opts: any) => {
    const key = Array.isArray(opts?.queryKey) ? opts.queryKey[0] : opts?.queryKey;
    if (key === "admin-codes-fsa-audit") return { data: { logs: [] }, isLoading: false, isError: false, refetch: vi.fn(), isFetching: false };
    return { data: (data.overview as any).__data, isLoading: false, isError: false, refetch: vi.fn(), isFetching: false };
  },
  useMutation: () => ({ mutate: vi.fn(), isPending: false }),
}));
vi.mock("next/link", () => ({ default: ({ href, children, ...props }: any) => React.createElement("a", { href, ...props }, children) }));

import Page from "../../app/admin/codes-fsa/page";

const base = {
  generatedAt: new Date("2026-11-29T10:00:00Z"),
  totals: { candidates: 20, verified: 15, unverified: 5, withCode: 10, codeSent: 6, codeUsed: 2, withAttestation: 4 },
  codes: { awaitingFirstEmail: 3, inReminders: 4, exhausted: 1, maxReminders: 6 },
  verification: { inReminders: 2, exhausted: 1, neverReminded: 2, maxReminders: 4 },
  nextRun: { at: new Date("2026-11-30T08:00:00Z"), firstCodes: 3, codeReminders: 1, verification: 2 },
  attention: {
    unverified: [{ id: "u1", name: "Alice", email: "alice@example.com", since: new Date("2026-11-20"), remindersSent: 2, lastReminderAt: null, emailVerified: false, fsaCode: null, fsaCodeMasked: null, fsaCodeSentAt: null, fsaCodeConfirmedAt: null, createdAt: new Date("2026-11-20") }],
    codes: [{ id: "u2", name: "Bob", email: "bob@example.com", since: null, remindersSent: 0, lastReminderAt: null, emailVerified: false, fsaCode: null, fsaCodeMasked: "FSA-2026•••••ab1a2", fsaCodeSentAt: null, fsaCodeConfirmedAt: null, createdAt: new Date("2026-11-20") }],
    unverifiedTotal: 1,
    codesTotal: 1,
  },
  seals: { available: true, checked: 5, mismatching: 0, stageMismatching: 0 },
};

function html(over: Record<string, unknown> = {}) {
  data.overview.__data = { ...base, ...over };
  return renderToStaticMarkup(React.createElement(Page));
}

describe("page /admin/codes-fsa", () => {
  it("affiche l'entonnoir, le prochain envoi et les comptes à suivre", () => {
    const out = html();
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

  it("masque les codes FSA par défaut et ne rend pas le code complet", () => {
    const out = html();
    expect(out).not.toContain("FSA-2026-M11-00002-ab1a2");
    expect(out).toContain("FSA-2026•••••ab1a2");
  });

  it("un comptage inconnu s'affiche « indisponible », pas 0", () => {
    const out = html({ totals: { ...base.totals, candidates: null }, nextRun: { ...base.nextRun, firstCodes: null } });
    expect(out).toContain("Candidats inscrits : indisponible");
    expect(out).toContain("Premiers envois du code : indisponible");
  });

  it("listes indisponibles : message, pas de tableau vide trompeur", () => {
    const out = html({ attention: { unverified: null, codes: null } });
    expect(out).toContain("Liste indisponible");
  });

  it("sceaux en écart : alerte et marche à suivre", () => {
    const out = html({ seals: { available: true, checked: 5, mismatching: 2, stageMismatching: 2 } });
    expect(out).toContain("2 attestation(s) sur 5");
    expect(out).toContain("dont 2 de stage");
    expect(out).toContain("reseal-stage-attestations");
  });

  it("sceaux indisponibles : jamais présentés comme valides", () => {
    const out = html({ seals: { available: false, checked: 0, mismatching: 0, stageMismatching: 0 } });
    expect(out).toContain("Contrôle indisponible");
    expect(out).not.toContain("toutes valides");
  });

  it("aucun compte à suivre", () => {
    const out = html({ attention: { unverified: [], codes: [] } });
    expect(out).toContain("Aucun compte à suivre.");
  });

  it("chaque ligne propose un renvoi en un clic vers la bonne action", () => {
    const out = html();
    expect(out).toContain("Renvoyer le lien de vérification à Alice");
    expect(out).toContain("Renvoyer le code FSA à Bob");
  });
});
