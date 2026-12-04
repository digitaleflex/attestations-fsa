import { describe, it, expect } from "vitest";
import {
  CANDIDATE_TABS,
  attestationAvailable,
  attestationState,
  buildJourney,
  buildTodo,
  examAwaitingCorrection,
  examSubmitted,
  isTabActive,
  journeyProgress,
  noteOn20,
  pastExams,
  pickNextExam,
  pickNextScheduled,
  refusedAttestation,
  resultPublished,
  resultState,
  selectNextAction,
  type ExamEntry,
} from "@/lib/candidate/dashboard";

const e = (over: Partial<ExamEntry>): ExamEntry => ({ id: "x", status: "AVAILABLE", ...over });

describe("pickNextExam", () => {
  it("une épreuve commencée passe avant une épreuve ouverte", () => {
    const next = pickNextExam([e({ id: "a", status: "AVAILABLE", type: "OFFICIAL" }), e({ id: "b", status: "IN_PROGRESS", type: "MOCK" })]);
    expect(next).toEqual({ action: "resume", exam: expect.objectContaining({ id: "b" }) });
  });
  it("l'officielle avant l'entraînement", () => {
    const next = pickNextExam([e({ id: "m", type: "MOCK" }), e({ id: "o", type: "OFFICIAL" })]);
    expect(next?.exam.id).toBe("o");
    expect(next?.action).toBe("start");
  });
  it("rien d'ouvert : null", () => {
    expect(pickNextExam([e({ status: "COMPLETED" }), e({ status: "SUBMITTED" })])).toBeNull();
    expect(pickNextExam([])).toBeNull();
  });
  it("ne modifie pas la liste reçue", () => {
    const list = [e({ id: "m", type: "MOCK" }), e({ id: "o", type: "OFFICIAL" })];
    pickNextExam(list);
    expect(list.map((x) => x.id)).toEqual(["m", "o"]);
  });
});

describe("selectNextAction — priorité unique (#493)", () => {
  const exam = { id: "e1", examName: "Examen", type: "OFFICIAL" } as ExamEntry;
  const scheduled = { id: "s1", title: "Session", scheduledAt: "2026-12-20T08:00:00Z" } as never;
  const todo = { href: "/profile", label: "Vérifier", status: "À faire" };

  it("reprend une épreuve commencée avant tout", () => {
    expect(
      selectNextAction({ next: { action: "resume", exam }, scheduled, topTodo: todo }),
    ).toEqual({ kind: "exam", action: "resume", exam });
  });

  it("commence une épreuve ouverte sans reprise en cours", () => {
    expect(
      selectNextAction({ next: { action: "start", exam }, scheduled, topTodo: todo }),
    ).toEqual({ kind: "exam", action: "start", exam });
  });

  it("à défaut, propose la session annoncée", () => {
    expect(selectNextAction({ next: null, scheduled, topTodo: todo })).toEqual({
      kind: "scheduled",
      scheduled,
    });
  });

  it("sans examen ni session, oriente vers la démarche prioritaire", () => {
    expect(selectNextAction({ next: null, scheduled: null, topTodo: todo })).toEqual({
      kind: "todo",
      ...todo,
    });
  });

  it("sans rien à faire, état calme", () => {
    expect(selectNextAction({ next: null, scheduled: null, topTodo: null })).toEqual({
      kind: "none",
    });
  });
});

describe("pickNextScheduled", () => {
  const now = new Date("2026-11-29T10:00:00Z");
  it("la plus proche dans le futur, en ignorant le passé et les dates invalides", () => {
    const s = pickNextScheduled(
      [
        { id: "past", scheduledAt: "2026-11-28T10:00:00Z" },
        { id: "far", scheduledAt: "2026-12-20T08:00:00Z" },
        { id: "bad", scheduledAt: "n'importe quoi" },
        { id: "near", scheduledAt: "2026-12-01T08:00:00Z" },
      ],
      now,
    );
    expect(s?.id).toBe("near");
  });
  it("aucune session future : null", () => {
    expect(pickNextScheduled([{ id: "p", scheduledAt: "2026-01-01T00:00:00Z" }], now)).toBeNull();
  });
});

describe("noteOn20 / resultState / pastExams", () => {
  it("convertit un pourcentage en note sur 20, bornée, à une décimale", () => {
    expect(noteOn20(75)).toBe(15);
    expect(noteOn20(66.6)).toBe(13.3);
    expect(noteOn20(120)).toBe(20);
    expect(noteOn20(-5)).toBe(0);
    expect(noteOn20(null)).toBeNull();
    expect(noteOn20(Number.NaN)).toBeNull();
  });
  it("libellés d'état en français", () => {
    expect(resultState(e({ status: "COMPLETED", passed: true }))).toEqual({ label: "Admis", tone: "success" });
    expect(resultState(e({ status: "COMPLETED", passed: false }))).toEqual({ label: "Non admis", tone: "danger" });
    expect(resultState(e({ status: "SUBMITTED" })).label).toBe("En correction");
  });
  it("ne garde que les épreuves passées, les plus récentes d'abord", () => {
    const list = pastExams([
      e({ id: "old", status: "COMPLETED", completedAt: "2026-10-01" }),
      e({ id: "open", status: "AVAILABLE" }),
      e({ id: "new", status: "SUBMITTED", completedAt: "2026-11-20" }),
    ]);
    expect(list.map((x) => x.id)).toEqual(["new", "old"]);
  });
});

describe("fidélité des statuts affichés", () => {
  it("une session expirée, archivée ou en attente n'est pas proposée à la reprise", () => {
    for (const status of ["EXPIRED", "ARCHIVED", "PENDING"]) {
      expect(pickNextExam([e({ status })])).toBeNull();
    }
    expect(pickNextExam([e({ status: "IN_PROGRESS" })])).toMatchObject({ action: "resume" });
  });

  it("des notes masquées ne sont pas un échec", () => {
    expect(resultState({ id: "x", status: "COMPLETED", passed: null, resultsHidden: true })).toEqual({
      label: "Notes masquées",
      tone: "neutral",
    });
  });

  it("une attestation verrouillée n'est pas téléchargeable", () => {
    expect(attestationState("VALIDATED", true)).toEqual({
      label: "Délibération en cours",
      tone: "warning",
      downloadable: false,
    });
    expect(attestationState("VALIDATED", false).downloadable).toBe(true);
    expect(attestationState("REVOKED").tone).toBe("danger");
  });
});

describe("buildTodo", () => {
  it("identité incomplète en tête, avec le pourquoi", () => {
    const items = buildTodo({ birthDate: null, birthPlace: "Cotonou", correctionPending: false, unreadAnnouncements: 0 });
    expect(items[0]).toMatchObject({ key: "identity", done: false, href: "/profile" });
    expect(items[0].detail).toMatch(/attestation/);
  });
  it("identité complète : cochée et reléguée en fin de liste", () => {
    const items = buildTodo({ birthDate: "2000-01-01", birthPlace: "Cotonou", correctionPending: false, unreadAnnouncements: 2 });
    expect(items.at(-1)).toMatchObject({ key: "identity", done: true });
    expect(items.find((i) => i.key === "announcements")?.label).toBe("2 annonces non lues");
  });
  it("demande de correction en cours : remplace « vérifier vos informations »", () => {
    const keys = buildTodo({ birthDate: "2000-01-01", birthPlace: "X", correctionPending: true, unreadAnnouncements: 0 }).map((i) => i.key);
    expect(keys).toContain("correction-pending");
    expect(keys).not.toContain("check-info");
  });
  it("un lieu de naissance vide (espaces) ne compte pas comme renseigné", () => {
    expect(buildTodo({ birthDate: "2000-01-01", birthPlace: "   ", correctionPending: false, unreadAnnouncements: 0 })[0].done).toBe(false);
  });

  it("distingue les trois actions avec motif, statut réel, lien et impact", () => {
    const items = buildTodo({ birthDate: null, birthPlace: null, correctionPending: false, unreadAnnouncements: 0 });
    const [profile, identity, official] = items;
    expect([profile.key, identity.key, official.key]).toEqual(["identity", "identity-doc", "check-info"]);
    for (const item of items) {
      expect(item.why.length).toBeGreaterThan(0);
      expect(item.status.length).toBeGreaterThan(0);
      expect(item.href).toMatch(/^\//);
      expect(item.impact).toMatch(/attestation|examens/);
    }
    expect(profile.status).toBe("À compléter");
    expect(identity.status).toBe("En attente de vérification");
  });

  it("le statut d'identité vient des données : vérifiée, refusée ou en attente", () => {
    const verified = buildTodo({ birthDate: "2000-01-01", birthPlace: "Cotonou", correctionPending: false, unreadAnnouncements: 0, identityStatus: "VERIFIED" });
    expect(verified.find((i) => i.key === "identity-doc")).toMatchObject({ done: true, status: "Identité vérifiée", tone: "success" });
    const rejected = buildTodo({ birthDate: "2000-01-01", birthPlace: "Cotonou", correctionPending: false, unreadAnnouncements: 0, identityStatus: "REJECTED", identityRejectReason: "photo floue" });
    expect(rejected.find((i) => i.key === "identity-doc")).toMatchObject({ status: "Pièce refusée", tone: "danger" });
    expect(rejected.find((i) => i.key === "identity-doc")?.detail).toContain("photo floue");
  });

  it("une demande de correction en cours est affichée comme telle", () => {
    const item = buildTodo({ birthDate: "2000-01-01", birthPlace: "Cotonou", correctionPending: true, unreadAnnouncements: 0 }).find((i) => i.key === "correction-pending");
    expect(item).toMatchObject({ status: "Demande en cours", tone: "warning", done: false });
  });

  it("rappelle que les examens restent accessibles même sans identité vérifiée", () => {
    const item = buildTodo({ birthDate: null, birthPlace: null, correctionPending: false, unreadAnnouncements: 0 }).find((i) => i.key === "identity-doc");
    expect(item?.impact).toContain("examens restent accessibles");
  });
});

describe("buildJourney — parcours alimenté par les données", () => {
  const base = {
    hasAccount: true,
    fsaCode: true,
    exams: [] as { status: string }[],
    past: [] as { status: string }[],
    attestations: [] as { status: string }[],
    identityVerified: true,
    nextExamAction: null as "start" | "resume" | null,
    hasScheduled: false,
  };

  it("ne marque aucune étape terminée sans preuve", () => {
    const steps = buildJourney(base);
    expect(steps.map((s) => s.state)).toEqual(["done", "done", "pending", "pending", "pending"]);
  });

  it("une session en cours rend l'étape Examen en cours, pas terminée", () => {
    const steps = buildJourney({ ...base, fsaCode: false, exams: [{ status: "IN_PROGRESS" }], nextExamAction: "resume" });
    expect(steps.find((s) => s.id === "exam")).toMatchObject({ state: "current", hint: "En cours" });
    // Code absent : bloqué et explicite, jamais « Disponible » (#492).
    expect(steps.find((s) => s.id === "code")).toMatchObject({ state: "blocked", hint: "Attribution en cours" });
  });

  it("le code présent marque l'étape terminée, l'absence de compte la laisse en attente", () => {
    expect(buildJourney({ ...base, fsaCode: true }).find((s) => s.id === "code")).toMatchObject({ state: "done" });
    expect(
      buildJourney({ ...base, hasAccount: false, fsaCode: false }).find((s) => s.id === "code"),
    ).toMatchObject({ state: "pending" });
  });

  it("sans e-mail vérifié, l'étape code demande la vérification", () => {
    expect(
      buildJourney({ ...base, fsaCode: false, emailVerified: false }).find((s) => s.id === "code"),
    ).toMatchObject({ state: "blocked", hint: "Vérifiez votre e-mail" });
  });

  it("un examen ouvert est disponible, une session annoncée reste en attente", () => {
    expect(buildJourney({ ...base, nextExamAction: "start" }).find((s) => s.id === "exam")).toMatchObject({ state: "available", hint: "Ouvert" });
    expect(buildJourney({ ...base, hasScheduled: true }).find((s) => s.id === "exam")).toMatchObject({ state: "pending", hint: "Session annoncée" });
  });

  it("la soumission rend Examen terminé et Résultat en cours", () => {
    const steps = buildJourney({ ...base, exams: [{ status: "SUBMITTED" }], past: [{ status: "SUBMITTED" }] });
    expect(steps.find((s) => s.id === "exam")?.state).toBe("done");
    expect(steps.find((s) => s.id === "result")).toMatchObject({ state: "current", hint: "En correction" });
  });

  it("seule une attestation VALIDATED/CLAIMED prouve l'étape terminée", () => {
    expect(buildJourney({ ...base, attestations: [{ status: "PENDING" }] }).find((s) => s.id === "attestation")).toMatchObject({ state: "current", hint: "En validation" });
    expect(buildJourney({ ...base, attestations: [{ status: "REJECTED" }] }).find((s) => s.id === "attestation")?.state).toBe("rejected");
    expect(buildJourney({ ...base, attestations: [{ status: "VALIDATED" }] }).find((s) => s.id === "attestation")?.state).toBe("done");
  });

  it("l'attestation est bloquée tant que l'identité n'est pas vérifiée", () => {
    expect(buildJourney({ ...base, identityVerified: false }).find((s) => s.id === "attestation")).toMatchObject({
      state: "blocked",
      hint: "Identité à vérifier",
    });
  });
});

describe("transitions métier Examen → Résultat → Attestation", () => {
  const base = {
    hasAccount: true,
    fsaCode: true,
    exams: [] as { status: string }[],
    past: [] as { status: string }[],
    attestations: [] as { status: string }[],
    identityVerified: true,
    nextExamAction: null as "start" | "resume" | null,
    hasScheduled: false,
  };
  const step = (id: string, steps: ReturnType<typeof buildJourney>) => {
    const found = steps.find((s) => s.id === id);
    if (!found) throw new Error(`Étape ${id} absente`);
    return found;
  };

  it("PENDING_REVIEW : Examen franchi, Résultat en correction, jamais terminé", () => {
    const steps = buildJourney({
      ...base,
      exams: [{ status: "PENDING_REVIEW" }],
      past: [{ status: "SUBMITTED" }],
    });
    expect(step("exam", steps).state).toBe("done");
    expect(step("result", steps)).toMatchObject({
      state: "current",
      hint: "En correction",
      status: "PENDING_REVIEW",
    });
    expect(examSubmitted([{ status: "PENDING_REVIEW" }])).toBe(true);
    expect(examAwaitingCorrection([{ status: "SUBMITTED" }])).toBe(true);
    expect(resultPublished([{ status: "PENDING_REVIEW" }])).toBe(false);
    expect(resultPublished([{ status: "SUBMITTED" }])).toBe(false);
  });

  it("GRADED : Résultat terminé seulement si la note est publiée (alias COMPLETED accepté)", () => {
    for (const status of ["GRADED", "COMPLETED"]) {
      const steps = buildJourney({ ...base, past: [{ status }] });
      expect(step("result", steps).state, status).toBe("done");
      expect(resultPublished([{ status }]), status).toBe(true);
    }
    const hidden = buildJourney({
      ...base,
      past: [{ status: "GRADED", resultsHidden: true }],
    });
    expect(step("result", hidden)).toMatchObject({
      state: "pending",
      hint: "En délibération",
    });
    expect(resultPublished([{ status: "GRADED", resultsHidden: true }])).toBe(false);
    expect(resultPublished([{ status: "COMPLETED", resultsHidden: true }])).toBe(false);
  });

  it("VALIDATED / CLAIMED non verrouillées : Attestation terminée", () => {
    for (const status of ["VALIDATED", "CLAIMED"]) {
      expect(step("attestation", buildJourney({ ...base, attestations: [{ status }] })).state, status).toBe("done");
      expect(attestationAvailable([{ status }]), status).toBe(true);
    }
  });

  it("VALIDATED / CLAIMED verrouillées : délibération, ni terminée ni disponible", () => {
    for (const status of ["VALIDATED", "CLAIMED"]) {
      expect(step("attestation", buildJourney({ ...base, attestations: [{ status, isLocked: true }] })), status).toMatchObject({
        state: "current",
        hint: "Délibération en cours",
        locked: true,
      });
      expect(attestationAvailable([{ status, isLocked: true }]), status).toBe(false);
    }
  });

  it("PENDING : Attestation en cours, pas terminée", () => {
    expect(step("attestation", buildJourney({ ...base, attestations: [{ status: "PENDING" }] }))).toMatchObject({
      state: "current",
      hint: "En validation",
      status: "PENDING",
    });
    expect(attestationAvailable([{ status: "PENDING" }])).toBe(false);
  });

  it("REJECTED / REVOKED : Attestation refusée, distincte de « en attente »", () => {
    for (const [status, label] of [["REJECTED", "Refusée"], ["REVOKED", "Révoquée"]] as const) {
      const steps = buildJourney({ ...base, attestations: [{ status }] });
      expect(step("attestation", steps), status).toMatchObject({ state: "rejected", hint: label, status });
      expect(refusedAttestation([{ status }])?.status).toBe(status);
    }
  });

  it("un refus reste visible même si l'identité n'est pas vérifiée", () => {
    const steps = buildJourney({
      ...base,
      identityVerified: false,
      attestations: [{ status: "REVOKED" }],
    });
    expect(step("attestation", steps).state).toBe("rejected");
  });

  it("une attestation disponible prime sur un refus antérieur", () => {
    const steps = buildJourney({
      ...base,
      attestations: [{ status: "REVOKED" }, { status: "VALIDATED" }],
    });
    expect(step("attestation", steps).state).toBe("done");
  });

  it("les sept statuts de l'issue sont couverts explicitement", () => {
    const resultCases = [
      ["PENDING_REVIEW", "current"],
      ["GRADED", "done"],
    ] as const;
    for (const [status, expected] of resultCases) {
      expect(step("result", buildJourney({ ...base, past: [{ status }] })).state, status).toBe(expected);
    }
    const attestationCases = [
      ["VALIDATED", "done"],
      ["CLAIMED", "done"],
      ["PENDING", "current"],
      ["REJECTED", "rejected"],
      ["REVOKED", "rejected"],
    ] as const;
    for (const [status, expected] of attestationCases) {
      expect(step("attestation", buildJourney({ ...base, attestations: [{ status }] })).state, status).toBe(expected);
    }
  });

  it("ni past.length ni attestations.length ne marquent Résultat/Attestation terminés", () => {
    const steps = buildJourney({
      ...base,
      past: [{ status: "SUBMITTED" }],
      attestations: [{ status: "PENDING" }, { status: "REJECTED" }],
    });
    // La copie soumise prouve l'étape Examen, mais ni le résultat ni le document.
    expect(step("result", steps).state).toBe("current");
    expect(step("attestation", steps).state).toBe("rejected");
    expect(steps.filter((s) => s.state === "done").map((s) => s.id)).toEqual([
      "signup",
      "code",
      "exam",
    ]);
  });
});

describe("journeyProgress — fil du parcours", () => {
  const ids = ["signup", "code", "exam", "result", "attestation"] as const;
  const states = (...values: ("done" | "current" | "available" | "blocked" | "pending")[]) =>
    values.map((state, i) => ({ id: ids[i], label: ids[i], state }));

  it("trois étapes terminées remplissent deux segments sur quatre", () => {
    expect(journeyProgress(states("done", "done", "done", "blocked", "pending"))).toBe(0.5);
  });

  it("aucune étape ou une seule terminée : fil vide", () => {
    expect(journeyProgress(states("pending", "pending", "pending", "pending", "pending"))).toBe(0);
    expect(journeyProgress(states("done", "current", "pending", "pending", "pending"))).toBe(0);
  });

  it("ne franchit jamais une étape non terminée", () => {
    expect(journeyProgress(states("done", "pending", "done", "done", "done"))).toBe(0);
    expect(journeyProgress(states("done", "done", "done", "done", "done"))).toBe(1);
  });
});

describe("onglets candidat", () => {
  it("5 onglets, chemins internes, libellés accentués", () => {
    expect(CANDIDATE_TABS.map((t) => t.label)).toEqual(["Accueil", "Épreuves", "Résultats", "Documents", "Profil"]);
  });
  it("actif sur la page et ses sous-pages, pas sur un simple préfixe", () => {
    expect(isTabActive("/exams", "/exams")).toBe(true);
    expect(isTabActive("/exams/abc", "/exams")).toBe(true);
    expect(isTabActive("/examsX", "/exams")).toBe(false);
    expect(isTabActive(null, "/exams")).toBe(false);
  });
});
