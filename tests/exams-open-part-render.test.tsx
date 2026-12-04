import { describe, it, expect } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { OpenQuestions, OpenQuestionField } from "@/app/(user)/exams/[id]/_components/OpenQuestions";
import { StepPartBuilder } from "@/components/exams/form-steps/step-part-builder";
import type { Part } from "@/components/exams/types";
import {
  candidateAnswerKeysForPart,
  candidateParts,
  openQuestionViews,
  orderedByOrder,
  usesQcmRenderer,
  type CandidateExamPart,
} from "@/lib/exams/candidate-exam";

/**
 * Issue #478 — une partie OPEN est une série de questions rédactionnelles.
 *
 * Les tests lisent le HTML rendu (comme `tests/exams-ui-a11y.test.tsx`), pas
 * seulement la source : une option QCM ou un corrigé dans une branche morte
 * ne passerait pas. Les questions arrivent volontairement DÉSORDONNÉES et
 * portent des champs interdits (corrigé, options fantômes) pour prouver que
 * la projection les élimine.
 */
const MODEL = "SECRET-MODELE-478";
const NOTES = "SECRET-BAREME-478";
const GHOST_OPTION = "Option fantôme QCM";

const openPart = {
  id: "part-open-1",
  title: "Partie A : État actuel de l'étang",
  type: "OPEN",
  order: 1,
  points: 6,
  scenario: "Contexte utile au candidat",
  questions: [
    {
      id: "q-c",
      text: "Troisième question rédactionnelle",
      type: "OPEN",
      order: 3,
      isRequired: false,
      modelAnswer: MODEL,
      gradingNotes: NOTES,
      options: [{ id: "o-ghost", text: GHOST_OPTION }],
    },
    {
      id: "q-a",
      text: "Première question rédactionnelle",
      type: "OPEN",
      order: 1,
      isRequired: true,
      modelAnswer: MODEL,
      gradingNotes: NOTES,
    },
    {
      id: "q-b",
      text: "Deuxième question rédactionnelle",
      type: "OPEN",
      order: 2,
      isRequired: true,
    },
  ],
} as unknown as CandidateExamPart;

function renderPart(part: CandidateExamPart = openPart): string {
  return renderToStaticMarkup(
    <OpenQuestions part={part} answers={{ "q-a": "Ma réponse\nlongue" }} onAnswerChange={() => {}} />,
  );
}

describe("partie OPEN — questions dans l'ordre configuré, identifiants stables", () => {
  it("trie par `order` sans toucher aux identifiants", () => {
    const views = openQuestionViews(openPart);
    expect(views.map((q) => q.id)).toEqual(["q-a", "q-b", "q-c"]);
    expect(views.map((q) => q.number)).toEqual([1, 2, 3]);
    expect(views.map((q) => q.isRequired)).toEqual([true, true, false]);
    // La vue est minimale : aucun champ de correction ne peut atteindre le DOM.
    expect(Object.keys(views[0]).sort()).toEqual([
      "id",
      "isRequired",
      "number",
      "order",
      "text",
    ]);
  });

  it("rend chaque libellé une fois, dans l'ordre, avec des ids stables", () => {
    const html = renderPart();
    const first = html.indexOf("Première question rédactionnelle");
    const second = html.indexOf("Deuxième question rédactionnelle");
    const third = html.indexOf("Troisième question rédactionnelle");
    expect(first).toBeGreaterThan(-1);
    expect(first).toBeLessThan(second);
    expect(second).toBeLessThan(third);
    for (const id of ["q-a", "q-b", "q-c"]) {
      expect(html).toContain(`id="q-${id}"`);
      expect(html).toContain(`id="answer-${id}"`);
      expect(html).toContain(`id="answer-help-${id}"`);
    }
    expect(html.match(/<textarea/g)).toHaveLength(3);
  });

  it("distingue obligatoire et facultatif", () => {
    const html = renderPart();
    expect(html.match(/Obligatoire/g)).toHaveLength(2);
    expect(html.match(/Facultatif/g)).toHaveLength(1);
  });

  it("ne retombe jamais sur les clés historiques part2/part3", () => {
    expect(candidateAnswerKeysForPart(openPart)).toEqual(["q-a", "q-b", "q-c"]);
    expect(candidateAnswerKeysForPart({
      ...openPart,
      questions: [],
    })).toEqual([]);
    expect(candidateAnswerKeysForPart({
      ...openPart,
      type: "CASE_STUDY",
      questions: [],
    })).toEqual(["part3"]);
  });

  it("ne bascule pas sur le moteur QCM, même avec des options historiques", () => {
    expect(usesQcmRenderer(openPart)).toBe(false);
    expect(usesQcmRenderer({ ...openPart, type: "QCM" })).toBe(true);
  });
});

describe("partie OPEN — aucune option QCM, aucun corrigé", () => {
  it("aucun radio, aucune option fantôme dans le DOM", () => {
    const html = renderPart();
    expect(html).not.toContain('type="radio"');
    expect(html).not.toContain("radio");
    expect(html).not.toContain(GHOST_OPTION);
    expect(html).not.toContain("isCorrect");
  });

  it("ni corrigé type, ni consignes de notation dans le DOM", () => {
    const html = renderPart();
    expect(html).not.toContain(MODEL);
    expect(html).not.toContain(NOTES);
    expect(html).not.toContain("modelAnswer");
    expect(html).not.toContain("gradingNotes");
  });

  it("le tri et la projection côté API retirent options et corrigés", () => {
    const unsortedParts = [{ ...openPart, order: 2 }, { ...openPart, id: "part-0", order: 1, questions: [] }];
    const projected = candidateParts(unsortedParts);
    expect(projected.map((p) => p.id)).toEqual(["part-0", "part-open-1"]);
    const questions = projected[1].questions ?? [];
    expect(questions.map((q) => q.id)).toEqual(["q-a", "q-b", "q-c"]);
    for (const question of questions) {
      expect(question).not.toHaveProperty("modelAnswer");
      expect(question).not.toHaveProperty("gradingNotes");
      expect(question).not.toHaveProperty("options");
      expect(JSON.stringify(question)).not.toContain(MODEL);
    }
    expect(JSON.stringify(projected)).not.toContain(NOTES);
  });

  it("une question QCM garde ses options id/texte, jamais isCorrect ni feedback", () => {
    const [question] = candidateParts([{
      ...openPart,
      type: "QCM",
      questions: [{
        id: "q-qcm",
        text: "Question à choix",
        type: "SINGLE_CHOICE",
        order: 1,
        options: [{ id: "o1", text: "Réponse A" }, { id: "o2", text: "Réponse B" }],
      }],
    }])[0].questions ?? [];
    expect(question.options).toEqual([
      { id: "o1", text: "Réponse A" },
      { id: "o2", text: "Réponse B" },
    ]);
    expect(JSON.stringify(question)).not.toContain("isCorrect");
    expect(JSON.stringify(question)).not.toContain("feedback");
  });
});

describe("zone de rédaction — multiligne, mobile et desktop", () => {
  it("zone élastique : hauteur minimale, croissance, défilement, pas de hauteur fixe", () => {
    const html = renderPart();
    expect(html).toContain("rows=\"6\"");
    expect(html).toContain("min-h-[8rem]");
    expect(html).toContain("max-h-[60vh]");
    expect(html).toContain("resize-y");
    expect(html).toContain("font-size:16px");
    expect(html).toContain("plusieurs paragraphes");
    expect(html).not.toContain("resize-none");
  });

  it("chaque zone a un nom accessible et une aide reliée par aria-describedby", () => {
    const html = renderPart();
    expect(html).toContain("aria-label=\"Votre réponse à la question 1\"");
    expect(html).toContain("aria-describedby=\"answer-help-q-a\"");
    expect(html).toContain("Réponse libre — plusieurs lignes possibles.");
  });

  it("les retours à la ligne d'une réponse existante sont conservés", () => {
    const html = renderPart();
    // Une `textarea` reçoit sa valeur comme contenu texte, pas comme attribut :
    // le saut de ligne réel doit être rendu tel quel.
    expect(html).toContain(">Ma réponse\nlongue</textarea>");
  });

  it("une question OPEN isolée rend aussi un textarea (garde anti-QCM)", () => {
    const html = renderToStaticMarkup(
      <OpenQuestionField
        question={{ id: "q-x", text: "Question", number: 1, order: 1, isRequired: false }}
        value=""
        onChange={() => {}}
      />,
    );
    expect(html).toContain("<textarea");
    expect(html).toContain("Facultatif");
    expect(html).not.toContain("radio");
  });
});

describe("tri stable", () => {
  it("départage les ordres égaux sans réordonner les identifiants", () => {
    const items = [
      { id: "a", order: 1 },
      { id: "b", order: 1 },
      { id: "c", order: 0 },
    ];
    expect(orderedByOrder(items).map((item) => item.id)).toEqual(["c", "a", "b"]);
  });
});

describe("formulaire admin — configuration OPEN canonique", () => {
  const adminPart = (type: Part["type"]): Part => ({
    id: "p-1",
    title: "Partie",
    type,
    duration: 20,
    points: 10,
    order: 1,
    enabled: true,
    questions: [
      {
        text: "Question",
        type: type === "OPEN" ? "OPEN" : "SINGLE_CHOICE",
        points: 10,
        order: 1,
        isRequired: true,
        options: [{ text: "Option historique", isCorrect: true }],
      },
    ],
  });

  it("une partie OPEN n'offre pas de type QCM dans le sélecteur admin", () => {
    const html = renderToStaticMarkup(
      <StepPartBuilder part={adminPart("OPEN")} onUpdatePart={() => {}} />,
    );
    expect(html).not.toContain('<option value="SINGLE_CHOICE"');
    expect(html).not.toContain('<option value="MULTIPLE_CHOICE"');
    expect(html).toContain('<option value="OPEN"');
    // Le corrigé reste éditable côté admin ; seul le candidat ne le voit pas.
    expect(html).toContain("Corrigé type");
  });

  it("une partie QCM garde ses types de choix", () => {
    const html = renderToStaticMarkup(
      <StepPartBuilder part={adminPart("QCM")} onUpdatePart={() => {}} />,
    );
    expect(html).toContain('<option value="SINGLE_CHOICE"');
    expect(html).toContain('<option value="MULTIPLE_CHOICE"');
  });
});
