import { describe, it, expect } from "vitest";
import {
  CANDIDATE_TABS,
  buildTodo,
  isTabActive,
  noteOn20,
  pastExams,
  pickNextExam,
  pickNextScheduled,
  resultState,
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
