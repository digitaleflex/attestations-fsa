import { describe, expect, it } from "vitest";
import {
  HOME_HIGHLIGHT_LIMIT,
  selectHomeFormations,
  toHomeExamHighlights,
  type HomeExamSource,
  type HomeFormationSource,
} from "@/lib/public/home-highlights";

const ZONE = "Africa/Porto-Novo";

const formations: HomeFormationSource[] = [
  {
    id: "f-1",
    name: "Pisciculture",
    category: "Pisciculture",
    description: "Élever des poissons en bassin.",
  },
  {
    id: "f-2",
    name: "Agriculture",
    category: "Agriculture",
    description: "Conduire une culture maraîchère.",
  },
  {
    id: "f-3",
    name: "Élevage",
    category: "Élevage",
    description: "",
  },
  {
    id: "f-4",
    name: "Transformation",
    category: "Agro-transformation",
    description: null,
  },
];

const exam: HomeExamSource & {
  description: string;
  duration: number;
  questions: string[];
} = {
  id: "e-1",
  name: "Certificat de pisciculture",
  title: null,
  status: "SCHEDULED",
  // Minuit local (UTC+1) le 14 mars 2026.
  opensOn: "2026-03-13T23:00:00.000Z",
  scheduledAt: new Date("2026-03-14T08:30:00Z"),
  // Contenu interdit avant ouverture : présent dans l'entrée, jamais lu.
  description: "Contenu confidentiel de l'épreuve",
  duration: 3600,
  questions: ["Q1"],
};

describe("selectHomeFormations", () => {
  it("garde l'ordre du catalogue et au plus trois formations", () => {
    const selected = selectHomeFormations(formations);
    expect(HOME_HIGHLIGHT_LIMIT).toBe(3);
    expect(selected.map((formation) => formation.id)).toEqual([
      "f-1",
      "f-2",
      "f-3",
    ]);
    expect(selected[0]).toEqual({
      id: "f-1",
      name: "Pisciculture",
      category: "Pisciculture",
      description: "Élever des poissons en bassin.",
    });
  });

  it("ne renvoie que des champs publics de formation", () => {
    for (const formation of selectHomeFormations(formations)) {
      expect(Object.keys(formation).sort()).toEqual([
        "category",
        "description",
        "id",
        "name",
      ]);
    }
  });

  it("gère un catalogue vide, une limite nulle ou sans description", () => {
    expect(selectHomeFormations([])).toEqual([]);
    expect(selectHomeFormations(formations, 0)).toEqual([]);
    expect(selectHomeFormations(formations, -2)).toEqual([]);
    expect(selectHomeFormations(formations)[2].description).toBeNull();
  });

  it("ne modifie pas le tableau source", () => {
    const before = formations.map((formation) => formation.id);
    selectHomeFormations(formations, 2);
    expect(formations.map((formation) => formation.id)).toEqual(before);
  });
});

describe("toHomeExamHighlights", () => {
  it("n'expose que les champs d'annonce d'une session", () => {
    const [highlight] = toHomeExamHighlights([exam], 3, ZONE);
    expect(Object.keys(highlight).sort()).toEqual([
      "id",
      "label",
      "openingLabel",
      "startLabel",
      "statusLabel",
    ]);
    for (const forbidden of [
      "description",
      "duration",
      "questions",
      "passingScore",
      "content",
    ]) {
      expect(highlight).not.toHaveProperty(forbidden);
    }
    expect(JSON.stringify(highlight)).not.toContain("Contenu confidentiel");
  });

  it("formate les dates dans le fuseau applicatif, pas celui de la machine", () => {
    const [highlight] = toHomeExamHighlights([exam], 3, ZONE);
    expect(highlight.openingLabel).toBe("Ouverture le 14 mars 2026");
    expect(highlight.startLabel).toBe("Début prévu le 14 mars 2026 à 09:30");
  });

  it("traduit le statut sans déduire une disponibilité", () => {
    const [scheduled] = toHomeExamHighlights([exam], 3, ZONE);
    expect(scheduled.statusLabel).toBe("Programmée");

    const [published] = toHomeExamHighlights(
      [{ ...exam, status: "PUBLISHED" }],
      3,
      ZONE,
    );
    expect(published.statusLabel).toBe("Publiée");

    const [other] = toHomeExamHighlights(
      [{ ...exam, status: "ARCHIVED" }],
      3,
      ZONE,
    );
    expect(other.statusLabel).toBe("ARCHIVED");
    expect(other.statusLabel).not.toBe("Ouverte");
  });

  it("reprend le titre quand le nom manque, et un libellé neutre si les deux manquent", () => {
    const [withTitle, withoutName] = toHomeExamHighlights(
      [
        { ...exam, name: null, title: "Session d'examen" },
        { ...exam, name: "", title: "  " },
      ],
      3,
      ZONE,
    );
    expect(withTitle.label).toBe("Session d'examen");
    expect(withoutName.label).toBe("Session d’examen");
  });

  it("gère l'absence de dates ou des dates invalides", () => {
    const [withoutDates] = toHomeExamHighlights(
      [{ ...exam, opensOn: null, scheduledAt: null }],
      3,
      ZONE,
    );
    expect(withoutDates.openingLabel).toBeNull();
    expect(withoutDates.startLabel).toBeNull();

    const [invalid] = toHomeExamHighlights(
      [{ ...exam, opensOn: "pas-une-date", scheduledAt: "pas-une-date" }],
      3,
      ZONE,
    );
    expect(invalid.openingLabel).toBeNull();
    expect(invalid.startLabel).toBeNull();
  });

  it("gère une liste vide et respecte la limite", () => {
    expect(toHomeExamHighlights([], 3, ZONE)).toEqual([]);
    expect(toHomeExamHighlights([exam, exam], 1, ZONE)).toHaveLength(1);
    expect(toHomeExamHighlights([exam], 0, ZONE)).toEqual([]);
  });

  it("ne modifie pas la session source", () => {
    const before = { ...exam };
    toHomeExamHighlights([exam], 3, ZONE);
    expect(exam).toEqual(before);
  });
});
