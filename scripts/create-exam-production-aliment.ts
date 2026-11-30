import { PrismaClient, ExamStatus, ExamType, QuestionType } from "@prisma/client";

const prisma = new PrismaClient();

const FORMATION_ID = "2673213b-701f-4f80-99c9-b9f8496dcaf3";

// 05/12/2026 16:30 Africa/Porto-Novo (UTC+1, pas d'heure d'été) = 15:30 UTC
const SCHEDULED_AT = new Date("2026-12-05T15:30:00.000Z");
// Jour d'ouverture : minuit Africa/Porto-Novo = 23:00 UTC la veille
const OPENS_ON = new Date("2026-12-04T23:00:00.000Z");

const SITUATION = `Vous êtes recruté comme chef de ferme piscicole à Abomey-Calavi. On vous confie la gestion d'un grand étang de 1 000 m² qui a été empoissonné il y a 1 mois avec 15 000 alevins de tilapia.

Aujourd'hui, le 1er du mois, vous faites le point technique avec vos techniciens :
- Le cahier de suivi indique 600 poissons morts retirés depuis la mise en charge.
- Lors de la pesée précédente (il y a 15 jours), la biomasse totale de l'étang était de 450 kg.
- Durant ces 15 derniers jours, vous avez distribué 16 sacs d'aliment de 25 kg (chaque sac coûte 14 000 FCFA).
- Ce matin, vous réalisez une nouvelle pesée d'échantillonnage : 80 poissons pris au hasard pèsent ensemble 4 400 g (4,4 kg).
- La température de l'eau est de 28 °C (taux de rationnement recommandé pour cette taille : 3,5 %).`;

async function main() {
  const formation = await prisma.formation.findUnique({
    where: { id: FORMATION_ID },
    select: { id: true, name: true, category: true },
  });

  if (!formation) {
    throw new Error(
      `Formation introuvable: ${FORMATION_ID}. Vérifiez l'ID ou le nom en base.`,
    );
  }

  console.log(`Formation cible: ${formation.name} (${formation.category})`);

  const existing = await prisma.exam.findFirst({
    where: {
      formationId: FORMATION_ID,
      title: "Épreuve de gestion piscicole (Tilapia)",
      scheduledAt: SCHEDULED_AT,
    },
    select: { id: true, title: true, status: true },
  });

  if (existing) {
    console.log(
      `Examen déjà présent, aucune création: ${existing.id} (${existing.status})`,
    );
    return;
  }

  const parts = [
    {
      title: "Partie A : État actuel de l'étang",
      type: "OPEN",
      duration: 10,
      points: 6,
      order: 1,
      scenario: SITUATION,
      questions: [
        {
          text: "Calculez le nombre exact de poissons vivants dans l'étang aujourd'hui.",
          type: QuestionType.OPEN,
          points: 1.5,
          order: 1,
        },
        {
          text: "Calculez le poids moyen d'un poisson (en grammes).",
          type: QuestionType.OPEN,
          points: 1.5,
          order: 2,
        },
        {
          text: "Calculez la biomasse totale actuelle de l'étang (en kg).",
          type: QuestionType.OPEN,
          points: 3,
          order: 3,
        },
      ],
    },
    {
      title: "Partie B : Planification du nourrissage et des commandes",
      type: "OPEN",
      duration: 10,
      points: 6,
      order: 2,
      questions: [
        {
          text: "Calculez la nouvelle ration alimentaire quotidienne à distribuer (en kg/jour).",
          type: QuestionType.OPEN,
          points: 2,
          order: 1,
        },
        {
          text: "Calculez la quantité totale d'aliment nécessaire pour les 15 prochains jours (en kg), puis déduisez le nombre de sacs de 25 kg à commander au fournisseur.",
          type: QuestionType.OPEN,
          points: 4,
          order: 2,
        },
      ],
    },
    {
      title: "Partie C : Bilan technique et financier des 15 derniers jours",
      type: "OPEN",
      duration: 10,
      points: 5,
      order: 3,
      questions: [
        {
          text: "Calculez le gain de biomasse réalisé sur les 15 derniers jours (en kg).",
          type: QuestionType.OPEN,
          points: 1.5,
          order: 1,
        },
        {
          text: "Calculez l'Indice de Consommation (IC) sur cette période et donnez votre avis technique sur la conduite de l'élevage.",
          type: QuestionType.OPEN,
          points: 2,
          order: 2,
        },
        {
          text: "Calculez le coût alimentaire pour produire 1 kg de poisson (en FCFA) durant cette période.",
          type: QuestionType.OPEN,
          points: 1.5,
          order: 3,
        },
      ],
    },
    {
      title: "Partie D : Prévision de récolte",
      type: "OPEN",
      duration: 10,
      points: 3,
      order: 4,
      questions: [
        {
          text: "Sachant que votre objectif de vente est un calibre moyen de 355 g et que vos poissons vont grossir en moyenne de 2,5 g par jour, dans combien de jours (et environ combien de mois) pourrez-vous lancer la grande récolte ?",
          type: QuestionType.OPEN,
          points: 3,
          order: 1,
        },
      ],
    },
  ];

  const totalPoints = parts.reduce((sum, p) => sum + p.points, 0);

  const exam = await prisma.exam.create({
    data: {
      name: "Épreuve de gestion piscicole (Tilapia)",
      title: "Épreuve de gestion piscicole (Tilapia)",
      description:
        "Compétences évaluées : biomasse, alimentation, gestion des stocks, durée et rentabilité financière.\n\n" +
        "Situation professionnelle\n\n" +
        SITUATION,
      formationId: FORMATION_ID,
      duration: 2400,
      passingScore: 70,
      totalPoints,
      randomizeQuestions: false,
      showResults: false,
      status: ExamStatus.SCHEDULED,
      type: ExamType.OFFICIAL,
      scheduledAt: SCHEDULED_AT,
      opensOn: OPENS_ON,
      session: "Décembre 2026",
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
    include: {
      formation: { select: { name: true } },
      parts: { include: { questions: true }, orderBy: { order: "asc" } },
    },
  });

  console.log("Examen créé avec succès:");
  console.log(`- id: ${exam.id}`);
  console.log(`- titre: ${exam.title}`);
  console.log(`- formation: ${exam.formation?.name}`);
  console.log(`- statut: ${exam.status}`);
  console.log(`- type: ${exam.type}`);
  console.log(`- scheduledAt: ${exam.scheduledAt?.toISOString()}`);
  console.log(`- opensOn: ${exam.opensOn?.toISOString()}`);
  console.log(`- passingScore: ${exam.passingScore}%`);
  console.log(`- totalPoints: ${exam.totalPoints}`);
  console.log(`- parties: ${exam.parts.length}`);
  console.log(
    `- questions: ${exam.parts.reduce((n, p) => n + p.questions.length, 0)}`,
  );
}

main()
  .catch((e) => {
    console.error("Erreur création examen:", e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
