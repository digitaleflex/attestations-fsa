import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

// Assigne les 3 blancs MOCK aux candidats, SANS toucher au code de génération.
// - MOCK reste ouvert sans inscription (eligibility inchangée).
// - On crée quand même des lignes ExamEnrollment ACTIVE pour tester le parcours
//   admin (assignation) + candidat (visibilité), traçabilité idempotente.
// - Aucune attestation ne peut partir : issueExamAttestation refuse MOCK.
// - Pas d'import de lib/exams/* : upsert direct pour rester exécutable en seed.

const BLANC_TITLES = [
  "Examen BLANC n°1 — Gestion piscicole (Tilapia) — Entraînement",
  "Examen BLANC n°2 — Gestion piscicole (Tilapia) — Entraînement",
  "Examen BLANC n°3 — Gestion piscicole (Tilapia) — Entraînement",
];

async function main() {
  const emails = process.argv.slice(2); // optionnel : emails ciblés
  const exams = await prisma.exam.findMany({
    where: { title: { in: BLANC_TITLES }, type: "MOCK" },
    select: { id: true, title: true, type: true },
  });

  if (exams.length === 0) {
    throw new Error("Aucun blanc MOCK trouvé. Créez-les d'abord avec scripts/create-exam-blanc-aliment.ts");
  }
  console.log(`Blancs trouvés: ${exams.map((e) => e.title).join(" | ")}`);

  const candidates = await prisma.user.findMany({
    where: {
      role: "USER",
      ...(emails.length > 0 ? { email: { in: emails } } : {}),
    },
    select: { id: true, email: true, examId: true },
  });

  if (candidates.length === 0) {
    console.log("Aucun candidat trouvé (role USER).");
    return;
  }

  for (const c of candidates) {
    // Ne pas écraser une restriction User.examId vers l'officiel :
    // si examId est posé, le candidat serait bloqué (403) sur les blancs.
    // On signale au lieu de modifier.
    if (c.examId) {
      console.log(`⚠️ ${c.email} a User.examId=${c.examId} (restriction active) : start blanc refusera 403 tant que ce champ pointe vers un autre examen. À vider côté admin si entraînement libre voulu.`);
    }
    for (const e of exams) {
      const now = new Date();
      await prisma.examEnrollment.upsert({
        where: { userId_examId: { userId: c.id, examId: e.id } },
        create: {
          userId: c.id,
          examId: e.id,
          status: "ACTIVE",
          source: "SEED",
          note: "Blanc entraînement 1/3-3/3 — MOCK sans attestation",
          createdAt: now,
          updatedAt: now,
        },
        update: {
          status: "ACTIVE",
          revokedAt: null,
          revokedById: null,
          revokeReason: null,
          updatedAt: now,
        },
      });
      console.log(`✅ ${c.email} -> ${e.title}`);
    }
  }
}

main()
  .catch((e) => {
    console.error("Erreur assignation blancs:", e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
