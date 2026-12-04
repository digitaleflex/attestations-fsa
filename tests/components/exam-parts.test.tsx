import { describe, it, expect } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import React from "react";
import {
  ExamEmptyState,
  ExamRow,
  ExamTabs,
  StatsStrip,
  StatusBadge,
  TypeBadge,
  statusLabel,
} from "@/components/candidate/exams/ExamParts";
import type { CandidateExam } from "@/lib/candidate/types";
import type { ScheduleView } from "@/lib/exams/schedule-ui";

const render = (element: React.ReactElement) => renderToStaticMarkup(element);

const exam = (over: Partial<CandidateExam> = {}): CandidateExam => ({
  id: "exam-1",
  examName: "Épreuve de gestion piscicole (Tilapia)",
  examDescription: "Élevage et qualité de l'eau.",
  status: "AVAILABLE",
  score: null,
  maxScore: 100,
  passingScore: 65,
  startedAt: null,
  completedAt: null,
  duration: "90 minutes",
  questionCount: 40,
  type: "OFFICIAL",
  isAvailable: true,
  scheduledAt: "2026-12-20T09:00:00Z",
  ...over,
});

const open = {
  canStart: true,
  opensAt: null,
  countdownTarget: null,
  phase: "OPEN",
} as unknown as ScheduleView;
const upcoming = {
  canStart: false,
  opensAt: "2026-12-20T00:00:00Z",
  countdownTarget: "2026-12-20T00:00:00Z",
  phase: "ANNOUNCED",
} as unknown as ScheduleView;

const row = (over: Partial<React.ComponentProps<typeof ExamRow>> = {}) =>
  render(
    React.createElement(ExamRow, {
      exam: exam(),
      locked: false,
      schedule: open,
      concerned: false,
      score: null,
      actionHref: "/exams/exam-1",
      actionLabel: "Commencer",
      onPrefetch: () => {},
      ...over,
    }),
  );

describe("ExamParts — badges et statuts", () => {
  it("couvre tous les états demandés avec un libellé textuel", () => {
    expect(statusLabel("AVAILABLE")).toBe("Disponible");
    expect(statusLabel("IN_PROGRESS")).toBe("En cours");
    expect(statusLabel("SUBMITTED")).toBe("En correction");
    expect(statusLabel("COMPLETED")).toBe("Terminé");
    expect(statusLabel("PENDING")).toBe("À venir");
    const html = render(
      React.createElement("div", null, [
        React.createElement(StatusBadge, { key: "a", status: "AVAILABLE" }),
        React.createElement(StatusBadge, { key: "b", status: "SUBMITTED" }),
        React.createElement(StatusBadge, { key: "c", status: "COMPLETED", locked: true }),
        React.createElement(TypeBadge, { key: "d", type: "MOCK" }),
        React.createElement(TypeBadge, { key: "e", type: "OFFICIAL" }),
      ]),
    );
    expect(html).toContain("Disponible");
    expect(html).toContain("En correction");
    expect(html).toContain("À venir");
    expect(html).toContain("Entraînement");
    expect(html).toContain("Officielle");
  });
});

describe("ExamParts — structure de la page", () => {
  it("onglets accessibles avec un seul état sélectionné", () => {
    const html = render(React.createElement(ExamTabs, { tab: "OFFICIAL", onChange: () => {} }));
    expect(html).toContain('role="tablist"');
    expect(html.match(/role="tab"/g)).toHaveLength(2);
    expect(html.match(/aria-selected="true"/g)).toHaveLength(1);
  });

  it("stats compactes, valeurs typées, sans cartes ni ombres", () => {
    const html = render(
      React.createElement(StatsStrip, {
        items: [
          { label: "Total", value: 12 },
          { label: "Disponibles", value: 3, tone: "brand" },
        ],
      }),
    );
    expect(html).toContain("<dl");
    expect(html).toContain("Total");
    expect(html).toContain("12");
    expect(html).not.toContain("shadow-");
  });

  it("état vide : message différent avec et sans filtre", () => {
    const plain = render(React.createElement(ExamEmptyState, { filtered: false, onReset: () => {} }));
    const filtered = render(React.createElement(ExamEmptyState, { filtered: true, onReset: () => {} }));
    expect(plain).toContain("Aucune épreuve disponible pour le moment");
    expect(plain).not.toContain("Réinitialiser le filtre");
    expect(filtered).toContain("Aucune épreuve ne correspond à ce filtre");
    expect(filtered).toContain("Réinitialiser le filtre");
  });
});

describe("ExamParts — lignes d'épreuve", () => {
  it("une épreuve ouverte propose l'action et les détails", () => {
    const html = row();
    expect(html).toContain("/exams/exam-1");
    expect(html).toContain("Commencer");
    expect(html).toContain("90 minutes");
    expect(html).toContain("40 questions");
    expect(html).not.toContain("Accès verrouillé");
  });

  it("une épreuve à venir ne révèle ni lien ni détails et explique le verrou", () => {
    const html = row({
      locked: true,
      schedule: upcoming,
      exam: exam({ status: "AVAILABLE" }),
      opensNote: React.createElement("p", { id: "opens-exam-1" }, "Ouverture le 20 décembre 2026"),
    });
    expect(html).not.toContain('href="/exams/exam-1"');
    expect(html).not.toContain("90 minutes");
    expect(html).not.toContain("Élevage et qualité de l'eau.");
    expect(html).toContain("Accès verrouillé");
    expect(html).toContain("aria-describedby=\"opens-exam-1\"");
    expect(html).toContain("Détails disponibles dès l&#x27;ouverture");
  });

  it("un score masqué n'est jamais affiché comme 0 %", () => {
    const html = row({ exam: exam({ status: "COMPLETED" }), score: null });
    expect(html).toContain("Notes masquées");
    expect(html).not.toContain("0%");
  });

  it("un résultat publié affiche le score réel", () => {
    const html = row({ exam: exam({ status: "COMPLETED" }), score: 82 });
    expect(html).toContain("Score obtenu");
    expect(html).toContain("82%");
  });

  it("une épreuve soumise indique la correction en cours", () => {
    const html = row({ exam: exam({ status: "SUBMITTED" }) });
    expect(html).toContain("En attente de correction");
    expect(html).toContain("En correction");
  });

  it("le badge « Concerné » apparaît seulement pour la formation visée", () => {
    expect(row({ concerned: true })).toContain("Concerné");
    expect(row({ concerned: false })).not.toContain("Concerné");
  });

  it("aucune ombre décorative dans le rendu", () => {
    expect(row()).not.toContain("shadow-");
  });

  // Les énoncés BLANC se découvrent au démarrage, pas dans la liste.
  it("ne divulgue pas l'énoncé d'un examen BLANC", () => {
    const html = row({ exam: exam({ type: "MOCK" }) });
    expect(html).not.toContain("Élevage et qualité de l'eau.");
    expect(html).toContain("communiqués uniquement au démarrage");
  });
});
