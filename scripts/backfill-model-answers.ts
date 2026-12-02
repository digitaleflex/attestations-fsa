import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

// Backfill des corrigés types (admin uniquement, jamais exposé candidat).
// Idempotent : upsert par (exam titre + part order + question order).
// Valeurs = celles de docs/exam-management/03-corriges-types-blancs.md.

type Key = { exam: RegExp; part: number; q: number; answer: string; notes: string };

const CORRIGES: Key[] = [
  // ---- Blanc 1 ----
  { exam: /BLANC n°1/, part: 1, q: 1, answer: "11 550 poissons vivants (12 000 − 450).", notes: "1,5 pt : calcul exact exigé." },
  { exam: /BLANC n°1/, part: 1, q: 2, answer: "45 g (3 150 g / 70).", notes: "1,5 pt : unité g exigée." },
  { exam: /BLANC n°1/, part: 1, q: 3, answer: "519,75 kg (11 550 × 45 g / 1000, ~520 accepté).", notes: "3 pts : 1 pt formule + 1 pt calcul + 1 pt conversion kg." },
  { exam: /BLANC n°1/, part: 2, q: 1, answer: "20,79 kg/j (519,75 × 4 %, ~20,8 accepté).", notes: "2 pts." },
  { exam: /BLANC n°1/, part: 2, q: 2, answer: "311,85 kg pour 15 j → 13 sacs de 25 kg (plafond de 12,47).", notes: "4 pts : 2 besoin + 2 sacs (entier supérieur obligatoire)." },
  { exam: /BLANC n°1/, part: 3, q: 1, answer: "159,75 kg (519,75 − 360).", notes: "1,5 pt." },
  { exam: /BLANC n°1/, part: 3, q: 2, answer: "IC = 300 / 159,75 = 1,88 → bonne conduite (IC < 2).", notes: "2 pts : 1 calcul + 1 avis cohérent." },
  { exam: /BLANC n°1/, part: 3, q: 3, answer: "≈ 1 014 FCFA/kg (162 000 / 159,75).", notes: "1,5 pt : tolérance ±2 %." },
  { exam: /BLANC n°1/, part: 4, q: 1, answer: "(350 − 45) / 2 = 152,5 j → ~153 j, ~5 mois.", notes: "3 pts : reste + jours + mois." },
  // ---- Blanc 2 ----
  { exam: /BLANC n°2/, part: 1, q: 1, answer: "9 700 poissons vivants (10 000 − 300).", notes: "1,5 pt." },
  { exam: /BLANC n°2/, part: 1, q: 2, answer: "50 g (3 000 g / 60).", notes: "1,5 pt." },
  { exam: /BLANC n°2/, part: 1, q: 3, answer: "485 kg (9 700 × 50 g / 1000).", notes: "3 pts." },
  { exam: /BLANC n°2/, part: 2, q: 1, answer: "16,98 kg/j (485 × 3,5 %, ~17 accepté).", notes: "2 pts." },
  { exam: /BLANC n°2/, part: 2, q: 2, answer: "254,63 kg pour 15 j → 11 sacs (plafond de 10,18).", notes: "4 pts." },
  { exam: /BLANC n°2/, part: 3, q: 1, answer: "205 kg (485 − 280).", notes: "1,5 pt." },
  { exam: /BLANC n°2/, part: 3, q: 2, answer: "IC = 250 / 205 = 1,22 → très bonne conduite.", notes: "2 pts." },
  { exam: /BLANC n°2/, part: 3, q: 3, answer: "≈ 683 FCFA/kg (140 000 / 205).", notes: "1,5 pt." },
  { exam: /BLANC n°2/, part: 4, q: 1, answer: "(400 − 50) / 2,5 = 140 j, ~4,5 mois.", notes: "3 pts." },
  // ---- Blanc 3 ----
  { exam: /BLANC n°3/, part: 1, q: 1, answer: "13 200 poissons vivants (14 000 − 800).", notes: "1,5 pt." },
  { exam: /BLANC n°3/, part: 1, q: 2, answer: "50 g (4 000 g / 80).", notes: "1,5 pt." },
  { exam: /BLANC n°3/, part: 1, q: 3, answer: "660 kg (13 200 × 50 g / 1000).", notes: "3 pts." },
  { exam: /BLANC n°3/, part: 2, q: 1, answer: "19,8 kg/j (660 × 3 %).", notes: "2 pts." },
  { exam: /BLANC n°3/, part: 2, q: 2, answer: "297 kg pour 15 j → 12 sacs (plafond de 11,88).", notes: "4 pts." },
  { exam: /BLANC n°3/, part: 3, q: 1, answer: "160 kg (660 − 500).", notes: "1,5 pt." },
  { exam: /BLANC n°3/, part: 3, q: 2, answer: "IC = 375 / 160 = 2,34 → à revoir (suralimentation ou pertes, ajuster ration et contrôles).", notes: "2 pts : avis critique exigé." },
  { exam: /BLANC n°3/, part: 3, q: 3, answer: "≈ 1 219 FCFA/kg (195 000 / 160).", notes: "1,5 pt." },
  { exam: /BLANC n°3/, part: 4, q: 1, answer: "(450 − 50) / 3 = 133,3 j → ~133–134 j, ~4,5 mois.", notes: "3 pts." },
  // ---- Officiel 05/12 (admin uniquement) ----
  { exam: /gestion piscicole \(Tilapia\)$/, part: 1, q: 1, answer: "14 400 poissons vivants (15 000 − 600).", notes: "1,5 pt." },
  { exam: /gestion piscicole \(Tilapia\)$/, part: 1, q: 2, answer: "55 g (4 400 g / 80).", notes: "1,5 pt." },
  { exam: /gestion piscicole \(Tilapia\)$/, part: 1, q: 3, answer: "792 kg (14 400 × 55 g / 1000).", notes: "3 pts." },
  { exam: /gestion piscicole \(Tilapia\)$/, part: 2, q: 1, answer: "27,72 kg/j (792 × 3,5 %).", notes: "2 pts." },
  { exam: /gestion piscicole \(Tilapia\)$/, part: 2, q: 2, answer: "415,8 kg pour 15 j → 17 sacs (plafond de 16,63).", notes: "4 pts." },
  { exam: /gestion piscicole \(Tilapia\)$/, part: 3, q: 1, answer: "342 kg (792 − 450).", notes: "1,5 pt." },
  { exam: /gestion piscicole \(Tilapia\)$/, part: 3, q: 2, answer: "IC = 400 / 342 = 1,17 → bonne conduite.", notes: "2 pts." },
  { exam: /gestion piscicole \(Tilapia\)$/, part: 3, q: 3, answer: "≈ 655 FCFA/kg (224 000 / 342).", notes: "1,5 pt." },
  { exam: /gestion piscicole \(Tilapia\)$/, part: 4, q: 1, answer: "(355 − 55) / 2,5 = 120 j, ~4 mois.", notes: "3 pts." },
];

async function main() {
  const exams = await prisma.exam.findMany({
    select: { id: true, title: true },
  });
  let updated = 0;
  for (const c of CORRIGES) {
    const exam = exams.find((e) => c.exam.test(e.title));
    if (!exam) continue;
    const part = await prisma.examPart.findFirst({
      where: { examId: exam.id, order: c.part },
      select: { id: true },
    });
    if (!part) continue;
    const res = await prisma.question.updateMany({
      where: { partId: part.id, order: c.q },
      data: { modelAnswer: c.answer, gradingNotes: c.notes },
    });
    updated += res.count;
  }
  console.log(`Corrigés types renseignés: ${updated} questions`);
}

main()
  .catch((e) => {
    console.error("Erreur backfill corrigés:", e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
