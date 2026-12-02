import { PrismaClient, ExamStatus, ExamType, QuestionType } from "@prisma/client";

const prisma = new PrismaClient();

const FORMATION_ID_OFFICIEL = process.env.BLANC_FORMATION_ID ?? "2673213b-701f-4f80-99c9-b9f8496dcaf3";
const FORMATION_NAME_OFFICIEL = "Production d'aliment"; // même formation que l'officiel du 05/12

// 3 essais d'entraînement avant l'officiel du 05/12.
// Contrainte actuelle : 1 session par (userId, examId) — @@unique.
// Donc 3 essais = 3 examens MOCK distincts, même format 40 min / 20 pts,
// énoncés différents. Aucun ne délivre d'attestation.
const BLANCS = [
  {
    title: "Examen BLANC n°1 — Gestion piscicole (Tilapia) — Entraînement",
    scheduledAt: new Date("2026-12-02T15:30:00.000Z"), // 02/12 16:30 Porto-Novo
    opensOn: new Date("2026-12-01T23:00:00.000Z"),
    session: "Décembre 2026 — Blanc 1/3",
    situation: `Vous êtes responsable d'un étang de 800 m² à Ouidah. Étang empoissonné il y a 1 mois avec 12 000 alevins de tilapia.

Aujourd'hui, le 1er du mois, point technique :
- 450 poissons morts retirés depuis la mise en charge.
- Biomasse il y a 15 jours : 360 kg.
- 12 sacs d'aliment de 25 kg distribués (13 500 FCFA/sac).
- Échantillon ce matin : 70 poissons = 3 150 g.
- Eau à 27 °C (ration recommandée : 4 %).`,
    objectif: "Sachant que votre objectif de vente est un calibre moyen de 350 g et que vos poissons vont grossir en moyenne de 2 g par jour, dans combien de jours (et environ combien de mois) pourrez-vous lancer la grande récolte ?",
    // Corrigé : 11 550 vivants, 45 g, 519,75 kg, 20,8 kg/j, 311,85 kg => 13 sacs, gain 159,75 kg, IC 1,88 bon, ~1 014 FCFA/kg, ~153 j (~5 mois)
  },
  {
    title: "Examen BLANC n°2 — Gestion piscicole (Tilapia) — Entraînement",
    scheduledAt: new Date("2026-12-03T15:30:00.000Z"), // 03/12 16:30 Porto-Novo
    opensOn: new Date("2026-12-02T23:00:00.000Z"),
    session: "Décembre 2026 — Blanc 2/3",
    situation: `Vous gérez un étang de 600 m² à Abomey-Calavi. Étang empoissonné il y a 1 mois avec 10 000 alevins de tilapia.

Point technique du 1er du mois :
- 300 poissons morts retirés depuis la mise en charge.
- Biomasse il y a 15 jours : 280 kg.
- 10 sacs d'aliment de 25 kg distribués (14 000 FCFA/sac).
- Échantillon ce matin : 60 poissons = 3 000 g.
- Eau à 28 °C (ration recommandée : 3,5 %).`,
    objectif: "Sachant que votre objectif de vente est un calibre moyen de 400 g et que vos poissons vont grossir en moyenne de 2,5 g par jour, dans combien de jours (et environ combien de mois) pourrez-vous lancer la grande récolte ?",
    // Corrigé : 9 700 vivants, 50 g, 485 kg, ~17 kg/j, ~255 kg => 11 sacs, gain 205 kg, IC ~1,22 bon, ~683 FCFA/kg, 140 j (~4,5 mois)
  },
  {
    title: "Examen BLANC n°3 — Gestion piscicole (Tilapia) — Entraînement",
    scheduledAt: new Date("2026-12-04T15:30:00.000Z"), // 04/12 16:30 Porto-Novo
    opensOn: new Date("2026-12-03T23:00:00.000Z"),
    session: "Décembre 2026 — Blanc 3/3",
    situation: `Vous pilotez un étang de 1 000 m² à Porto-Novo. Étang empoissonné il y a 1 mois avec 14 000 alevins de tilapia.

Point technique du 1er du mois :
- 800 poissons morts retirés depuis la mise en charge.
- Biomasse il y a 15 jours : 500 kg.
- 15 sacs d'aliment de 25 kg distribués (13 000 FCFA/sac).
- Échantillon ce matin : 80 poissons = 4 000 g.
- Eau à 26 °C (ration recommandée : 3 %).`,
    objectif: "Sachant que votre objectif de vente est un calibre moyen de 450 g et que vos poissons vont grossir en moyenne de 3 g par jour, dans combien de jours (et environ combien de mois) pourrez-vous lancer la grande récolte ?",
    // Corrigé : 13 200 vivants, 50 g, 660 kg, 19,8 kg/j, 297 kg => 12 sacs, gain 160 kg, IC ~2,34 à revoir (suralimentation ou pertes), ~1 219 FCFA/kg, ~134 j (~4,5 mois)
  },
];

function buildParts(situation: string, objectif: string) {
  return [
    {
      title: "Partie A : État actuel de l'étang (BLANC)",
      type: "OPEN",
      duration: 10,
      points: 6,
      order: 1,
      scenario: situation,
      questions: [
        { text: "Calculez le nombre exact de poissons vivants dans l'étang aujourd'hui.", type: QuestionType.OPEN, points: 1.5, order: 1 },
        { text: "Calculez le poids moyen d'un poisson (en grammes).", type: QuestionType.OPEN, points: 1.5, order: 2 },
        { text: "Calculez la biomasse totale actuelle de l'étang (en kg).", type: QuestionType.OPEN, points: 3, order: 3 },
      ],
    },
    {
      title: "Partie B : Planification du nourrissage et des commandes (BLANC)",
      type: "OPEN",
      duration: 10,
      points: 6,
      order: 2,
      questions: [
        { text: "Calculez la nouvelle ration alimentaire quotidienne à distribuer (en kg/jour).", type: QuestionType.OPEN, points: 2, order: 1 },
        { text: "Calculez la quantité totale d'aliment nécessaire pour les 15 prochains jours (en kg), puis déduisez le nombre de sacs de 25 kg à commander au fournisseur.", type: QuestionType.OPEN, points: 4, order: 2 },
      ],
    },
    {
      title: "Partie C : Bilan technique et financier des 15 derniers jours (BLANC)",
      type: "OPEN",
      duration: 10,
      points: 5,
      order: 3,
      questions: [
        { text: "Calculez le gain de biomasse réalisé sur les 15 derniers jours (en kg).", type: QuestionType.OPEN, points: 1.5, order: 1 },
        { text: "Calculez l'Indice de Consommation (IC) sur cette période et donnez votre avis technique sur la conduite de l'élevage.", type: QuestionType.OPEN, points: 2, order: 2 },
        { text: "Calculez le coût alimentaire pour produire 1 kg de poisson (en FCFA) durant cette période.", type: QuestionType.OPEN, points: 1.5, order: 3 },
      ],
    },
    {
      title: "Partie D : Prévision de récolte (BLANC)",
      type: "OPEN",
      duration: 10,
      points: 3,
      order: 4,
      questions: [{ text: objectif, type: QuestionType.OPEN, points: 3, order: 1 }],
    },
  ];
}

async function main() {
  const byId = await prisma.formation.findUnique({
    where: { id: FORMATION_ID_OFFICIEL },
    select: { id: true, name: true, category: true },
  });
  const byName = byId ?? (await prisma.formation.findFirst({
    where: { name: FORMATION_NAME_OFFICIEL },
    select: { id: true, name: true, category: true },
  }));
  const fallback = byName ?? (await prisma.formation.findFirst({
    select: { id: true, name: true, category: true },
  }));
  if (!fallback) throw new Error(`Aucune formation en base.`);
  const FORMATION_ID = fallback.id;
  const formation = fallback;

  console.log(`Formation cible: ${formation.name} (${formation.category})`);

  for (const blanc of BLANCS) {
    const existing = await prisma.exam.findFirst({
      where: { formationId: FORMATION_ID, title: blanc.title, scheduledAt: blanc.scheduledAt },
      select: { id: true, status: true, type: true },
    });
    if (existing) {
      console.log(`Déjà présent, ignoré: ${blanc.title} (${existing.id})`);
      continue;
    }

    const parts = buildParts(blanc.situation, blanc.objectif);
    const totalPoints = parts.reduce((s, p) => s + p.points, 0);

    const exam = await prisma.exam.create({
      data: {
        name: blanc.title,
        title: blanc.title,
        description:
          "EXAMEN BLANC — Entraînement uniquement, sans attestation.\n\n" +
          "Même format que l'épreuve officielle du 05/12 (4 parties OPEN, 9 questions, 20 points, 40 minutes), " +
          "mais énoncé et chiffres DIFFÉRENTS. Essai " + blanc.session + ". " +
          "Réussir ce blanc ne donne aucun droit à l'attestation officielle.\n\n" +
          "Situation professionnelle\n\n" +
          blanc.situation,
        formationId: FORMATION_ID,
        duration: 2400,
        passingScore: 70,
        totalPoints,
        randomizeQuestions: false,
        showResults: false,
        status: ExamStatus.SCHEDULED,
        type: ExamType.MOCK,
        scheduledAt: blanc.scheduledAt,
        opensOn: blanc.opensOn,
        session: blanc.session,
        part1Enabled: false,
        part2Enabled: true,
        part3Enabled: false,
        part1Questions: 0,
        part2Questions: 9,
        part1Points: 0,
        part2Points: 20,
        part3Points: 0,
        part3Mode: "digital",
        parts: {
          create: parts.map((p) => ({
            title: p.title,
            type: p.type,
            duration: p.duration,
            points: p.points,
            order: p.order,
            scenario: p.scenario,
            questions: {
              create: p.questions.map((q) => ({
                text: q.text,
                type: q.type,
                points: q.points,
                order: q.order,
              })),
            },
          })),
        },
      },
      include: { parts: { include: { questions: true } } },
    });

    console.log(`Blanc créé: ${exam.id} — ${exam.title}`);
  }
}

main()
  .catch((e) => {
    console.error("Erreur création examens blancs:", e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
