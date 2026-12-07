import { PrismaClient, ExamStatus, ExamType } from "@prisma/client";

const prisma = new PrismaClient();

// Épreuve de rattrapage — Gestion piscicole (Tilapia).
// Duplique TOUTE la structure de l'examen officiel du 05/12/2026
// (4 parties OPEN, 9 questions) et reprogramme au samedi 13/12/2026.
//
// Historique : créé une première fois à 16h30 WAT, avancé à 14h00 WAT
// le 07/12/2026. Le script est IDEMPOTENT : relancé, il aligne l'heure
// et complète les inscriptions au lieu de dupliquer.
const SOURCE_EXAM_ID = "680f42b6-d37b-45a7-97d9-038dba34a3ef";

// 13/12/2026 14:00 Africa/Porto-Novo (UTC+1, pas d'heure d'été) = 13:00 UTC
const RATTRAPAGE_AT = new Date("2026-12-13T13:00:00.000Z");
// Jour d'ouverture : minuit Africa/Porto-Novo = 23:00 UTC la veille
const OPENS_ON = new Date("2026-12-12T23:00:00.000Z");

const TITLE = "Épreuve de gestion piscicole (Tilapia) (Rattrapage)";

// Convoqués (par e-mail, stable dans le temps contrairement aux ids).
const BENEFICIARIES = [
  "azanmassobertin@gmail.com",
  "biokonraadele@gmail.com",
  "romanceayinou734@gmail.com",
];

async function main() {
  const source = await prisma.exam.findUnique({
    where: { id: SOURCE_EXAM_ID },
    include: {
      parts: {
        orderBy: { order: "asc" },
        include: { questions: { orderBy: { order: "asc" } } },
      },
    },
  });
  if (!source) {
    throw new Error(`Examen source introuvable: ${SOURCE_EXAM_ID}`);
  }

  let exam = await prisma.exam.findFirst({
    where: { title: TITLE, formationId: source.formationId },
    select: { id: true, status: true, scheduledAt: true },
  });

  if (exam) {
    // Aligne l'heure (avancée 16h30 -> 14h WAT le 07/12/2026) et le statut.
    if (
      exam.scheduledAt?.getTime() !== RATTRAPAGE_AT.getTime() ||
      exam.status !== ExamStatus.SCHEDULED
    ) {
      exam = await prisma.exam.update({
        where: { id: exam.id },
        data: {
          scheduledAt: RATTRAPAGE_AT,
          opensOn: OPENS_ON,
          status: ExamStatus.SCHEDULED,
        },
        select: { id: true, status: true, scheduledAt: true },
      });
      console.log(
        `Rattrapage reprogrammé: ${exam.scheduledAt?.toISOString()} (${exam.status})`,
      );
    } else {
      console.log("Rattrapage déjà à jour, aucune modification.");
    }
  } else {
    const created = await prisma.exam.create({
      data: {
        name: `${source.name} (Rattrapage)`,
        title: TITLE,
        description: source.description,
        formationId: source.formationId,
        duration: source.duration,
        passingScore: source.passingScore,
        totalPoints: source.totalPoints,
        randomizeQuestions: source.randomizeQuestions,
        showResults: source.showResults,
        status: ExamStatus.SCHEDULED,
        type: ExamType.OFFICIAL,
        scheduledAt: RATTRAPAGE_AT,
        opensOn: OPENS_ON,
        session: "Rattrapage — Décembre 2026",
        part1Enabled: source.part1Enabled,
        part2Enabled: source.part2Enabled,
        part3Enabled: source.part3Enabled,
        part1Questions: source.part1Questions,
        part2Questions: source.part2Questions,
        part1Points: source.part1Points,
        part2Points: source.part2Points,
        part3Points: source.part3Points,
        part3Mode: source.part3Mode,
        part1AutoGrade: source.part1AutoGrade,
        internshipEnabled: source.internshipEnabled,
        parts: {
          create: source.parts.map((p) => ({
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
                isRequired: q.isRequired,
                modelAnswer: q.modelAnswer,
                gradingNotes: q.gradingNotes,
              })),
            },
          })),
        },
      },
      include: {
        parts: { include: { questions: true } },
      },
    });
    exam = { id: created.id, status: created.status, scheduledAt: created.scheduledAt };
    console.log(
      `Rattrapage créé: ${created.id} — ${created.parts.length} parties, ` +
        `${created.parts.reduce((n, p) => n + p.questions.length, 0)} questions.`,
    );
  }

  // Inscriptions (idempotent : seules les manquantes sont créées).
  const users = await prisma.user.findMany({
    where: { email: { in: BENEFICIARIES } },
    select: { id: true, email: true },
  });
  const missing = BENEFICIARIES.filter(
    (email) => !users.some((u) => u.email === email),
  );
  if (missing.length > 0) {
    throw new Error(`Comptes introuvables: ${missing.join(", ")}`);
  }
  let enrolled = 0;
  for (const user of users) {
    const existing = await prisma.examEnrollment.findFirst({
      where: { userId: user.id, examId: exam.id },
      select: { id: true, status: true },
    });
    if (existing) {
      if (existing.status !== "ACTIVE") {
        await prisma.examEnrollment.update({
          where: { id: existing.id },
          data: { status: "ACTIVE" },
        });
        console.log(`Inscription réactivée: ${user.email}`);
      }
      continue;
    }
    await prisma.examEnrollment.create({
      data: { userId: user.id, examId: exam.id, status: "ACTIVE" },
    });
    enrolled += 1;
    console.log(`Inscrit: ${user.email}`);
  }
  console.log(
    `Terminé: examen ${exam.id} à ${exam.scheduledAt?.toISOString()}, ${enrolled} nouvelle(s) inscription(s).`,
  );
}

main()
  .catch((e) => {
    console.error("Erreur création rattrapage:", e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
