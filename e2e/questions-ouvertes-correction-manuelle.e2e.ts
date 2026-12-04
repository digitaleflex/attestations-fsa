/**
 * Preuve E2E du cycle complet « questions ouvertes → correction manuelle »
 * (issue #482). À exécuter UNIQUEMENT en environnement E2E dédié :
 *
 *   pnpm e2e:setup
 *   pnpm exec playwright test e2e/questions-ouvertes-correction-manuelle.e2e.ts
 *
 * Elles sont exécutées par le job `e2e` de `.github/workflows/test.yml` avec la
 * base isolée `E2E_DATABASE_URL`. En local, exporter cette variable avant le run.
 * Elles créent des examens fictifs via l'API admin réelle, inscrivent le
 * candidat fictif semé, puis NETTOIENT toute la structure créée en `afterAll`.
 * Aucune donnée réelle n'est lue ni modifiée : l'oracle base ne sert qu'à
 * vérifier l'absence de doublon et l'absence de note automatique.
 *
 * Le type MOCK est choisi volontairement : le parcours métier (correction
 * manuelle, publication, masquage) est identique, sans émettre d'attestation.
 */
import { test, expect, type Page } from "@playwright/test";
import { loginAsAdmin, loginAsCandidate } from "./support/auth";
import { CANDIDATE_EMAIL } from "./setup/env";
import { withE2eDb } from "./setup/db";
import {
  FULL_MANUAL_SCORES,
  LONG_ANSWER,
  QA_EXAM,
  SHORT_ANSWER,
  makeOpenExamParts,
} from "../tests/helpers/open-manual-fixtures";

const SECRET = "CORRIGE_TYPE_SECRET_Q1";
const createdExamIds: string[] = [];

test.describe.configure({ mode: "serial", retries: 0 });

async function candidateId(): Promise<string> {
  return withE2eDb(async (prisma) => {
    const user = await prisma.user.findUnique({
      where: { email: CANDIDATE_EMAIL },
      select: { id: true },
    });
    if (!user) throw new Error("[e2e #482] candidat fictif semé introuvable");
    return user.id;
  });
}

/** Configuration admin réelle (POST /api/exams) + inscription du candidat. */
async function configureOpenManualExam(page: Page) {
  await page.context().clearCookies();
  await loginAsAdmin(page);

  const parts = makeOpenExamParts().map((part) => ({
    title: part.title,
    type: part.type,
    duration: part.duration,
    points: part.points,
    order: part.order,
    ...(part.scenario ? { scenario: part.scenario } : {}),
    questions: part.questions.map((question) => ({
      text: question.text,
      type: question.type,
      points: question.points,
      order: question.order,
      isRequired: question.isRequired,
      modelAnswer: question.modelAnswer,
      gradingNotes: question.gradingNotes,
      options: question.options.map((option) => ({
        text: option.text,
        isCorrect: option.isCorrect,
      })),
    })),
  }));

  const response = await page.request.post("/api/exams", {
    data: {
      title: `${QA_EXAM.title} — ${Date.now()}`,
      description: QA_EXAM.description,
      status: "PUBLISHED",
      // MOCK : même flux de correction, sans émission d'attestation.
      type: "MOCK",
      scheduledAt: QA_EXAM.scheduledAt.toISOString(),
      part1AutoGrade: false, // désactivation EXPLICITE
      internshipEnabled: false,
      parts,
    },
  });
  expect(
    response.status(),
    `configuration refusée : ${await response.text()}`,
  ).toBe(201);

  const exam = (await response.json()) as {
    id: string;
    part1AutoGrade: boolean;
    parts: Array<{ id: string; order: number; type: string; questions: Array<{ id: string }> }>;
  };
  createdExamIds.push(exam.id);
  expect(exam.part1AutoGrade).toBe(false);
  expect(exam.parts[0].type).toBe("OPEN");
  expect(exam.parts[0].questions).toHaveLength(3);

  const userId = await candidateId();
  await withE2eDb(async (prisma) => {
    await prisma.examEnrollment.upsert({
      where: { userId_examId: { userId, examId: exam.id } },
      create: { userId, examId: exam.id, status: "ACTIVE", source: "ADMIN_ASSIGNMENT" },
      update: { status: "ACTIVE" },
    });
  });
  return exam;
}

async function startAsCandidate(page: Page, examId: string) {
  await page.context().clearCookies();
  await loginAsCandidate(page);
  const started = await page.request.post(`/api/exams/${examId}/start`);
  expect(started.status(), await started.text()).toBe(201);
}

test.afterAll(async () => {
  await withE2eDb(async (prisma) => {
    for (const examId of createdExamIds) {
      // Les parts/questions, sessions et inscriptions sont en cascade.
      await prisma.examSession.deleteMany({ where: { examId } });
      await prisma.examEnrollment.deleteMany({ where: { examId } });
      await prisma.exam.deleteMany({ where: { id: examId } });
    }
  });
  createdExamIds.length = 0;
});

test("cycle complet : configuration, rédaction, restauration, soumission, correction, publication contrôlée", async ({
  page,
}) => {
  // `next dev` compile à froid les routes (≈ 50 s ici) : garder une marge.
  test.setTimeout(300_000);
  const exam = await configureOpenManualExam(page);
  const [q1, q2, q3] = exam.parts[0].questions.map((question) => question.id);

  // Le corrigé type n'est JAMAIS exposé au candidat.
  await page.context().clearCookies();
  await loginAsCandidate(page);
  const candidateExam = await page.request.get(`/api/exams/${exam.id}`);
  expect(candidateExam.status()).toBe(200);
  const examPayload = JSON.stringify(await candidateExam.json());
  expect(examPayload).not.toContain(SECRET);
  expect(examPayload).not.toContain("gradingNotes");
  expect(examPayload).not.toContain("isCorrect");

  await startAsCandidate(page, exam.id);

  // 1. Rédaction via l'interface, avec une réponse longue et multilignes.
  await page.goto(`/exams/${exam.id}`);
  await expect(page.getByRole("heading", { name: /Comment l.épreuve se déroule/ })).toBeVisible();
  await page.getByRole("checkbox").check();
  await page.getByRole("button", { name: /D.marrer l.épreuve/ }).click();
  await expect(page.getByRole("heading", { name: /Partie 1 - Questions ouvertes/ })).toBeVisible({
    timeout: 60_000,
  });
  await page.locator(`#answer-${q1}`).fill(LONG_ANSWER);
  await page.locator(`#answer-${q2}`).fill(SHORT_ANSWER);
  // q3 reste vide : question facultative.

  // 2. Sauvegarde du brouillon, puis refresh : restauration intégrale.
  const answers = { [q1]: LONG_ANSWER, [q2]: SHORT_ANSWER, [q3]: "" };
  const draftSave = await page.request.post(`/api/exams/${exam.id}/draft`, {
    // Le client a déjà auto-sauvegardé avec une révision issue de Date.now() :
    // le POST explicite doit porter une révision plus récente, sinon la garde
    // anti-écrasement répond légitimement 409 DRAFT_STALE.
    data: { answers, timeRemaining: 1800, currentPart: 1, revision: Date.now() + 1000 },
  });
  expect(draftSave.status()).toBe(200);

  await page.reload();
  await expect(page.getByRole("heading", { name: /Comment l.épreuve se déroule/ })).toBeVisible();
  await page.getByRole("checkbox").check();
  await page.getByRole("button", { name: /D.marrer l.épreuve/ }).click();
  await expect.poll(() => page.locator(`#answer-${q1}`).inputValue()).toBe(LONG_ANSWER);
  expect(await page.locator(`#answer-${q2}`).inputValue()).toBe(SHORT_ANSWER);

  // 3. Perte réseau pendant la composition : la dernière version reçue reste
  // récupérable après reconnexion (aucune troncature, aucun effacement).
  const draftUrl = `/api/exams/${exam.id}/draft`;
  // Panne réseau simulée par AbortController dans la page : `page.route`
  // peut laisser le fetch en attente dans `page.evaluate` et bloquer le test.
  const offlineResult = await page.evaluate(
    async ({ url, body }) => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 500);
      try {
        const response = await fetch(url, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body),
          signal: controller.signal,
        });
        return response.status;
      } catch {
        return "failed";
      } finally {
        clearTimeout(timer);
      }
    },
    {
      // Port fermé : la requête ne peut pas atteindre l'application, ce qui
      // simule une vraie perte réseau sans dépendre du timing d'un abort.
      url: `http://127.0.0.1:1${draftUrl}`,
      body: {
        answers: { [q1]: "texte perdu pendant la panne", [q2]: SHORT_ANSWER },
        timeRemaining: 1700,
        currentPart: 1,
        revision: Date.now() + 2000,
      },
    },
  );
  expect(offlineResult).toBe("failed");
  const recovered = await page.request.get(draftUrl);
  expect(recovered.status()).toBe(200);
  expect(((await recovered.json()) as any).draft.answers[q1]).toBe(LONG_ANSWER);

  // 4. Soumission depuis le navigateur (cookies réels), puis double soumission.
  const submittedAnswers = {
    [q1]: await page.locator(`#answer-${q1}`).inputValue(),
    [q2]: await page.locator(`#answer-${q2}`).inputValue(),
    [q3]: "",
  };
  const submitted = await page.request.post(`/api/exams/${exam.id}/submit`, {
    data: { answers: submittedAnswers },
  });
  expect(submitted.status(), await submitted.text()).toBe(201);
  const submission = (await submitted.json()) as {
    submissionId: string;
    status: string;
    scorePart1: number | null;
  };
  expect(submission.status).toBe("PENDING_REVIEW");
  expect(submission.scorePart1).toBeNull(); // aucune note automatique
  const duplicated = await page.request.post(`/api/exams/${exam.id}/submit`, {
    data: { answers: submittedAnswers },
  });
  // #474 — rejeu idempotent : la copie déjà enregistrée est rendue (200 +
  // `replayed`) sans aucune seconde écriture ni effet de bord.
  expect(duplicated.status()).toBe(200);
  expect((await duplicated.json()).replayed).toBe(true);

  await withE2eDb(async (prisma) => {
    const sessions = await prisma.examSession.findMany({
      where: { examId: exam.id, userId: await candidateId() },
      select: { id: true, status: true, scorePart1: true, answers: true },
    });
    expect(sessions).toHaveLength(1); // pas de copie dupliquée
    expect(sessions[0].id).toBe(submission.submissionId);
    expect(sessions[0].status).toBe("PENDING_REVIEW");
    expect(sessions[0].scorePart1).toBe(0); // aucune note auto stockée
    expect((sessions[0].answers as any)[q1]).toBe(LONG_ANSWER);
  });

  // 5. Notes masquées avant publication, côté candidat.
  const beforeGrading = await page.request.get(`/api/user/results/${submission.submissionId}`);
  expect(beforeGrading.status()).toBe(200);
  const beforeBody = await beforeGrading.json();
  expect(beforeBody.scorePart1).toBeNull();
  expect(beforeBody.totalScore).toBeNull();
  expect(beforeBody.partScores).toEqual([]);
  expect(JSON.stringify(beforeBody)).not.toContain(SECRET);

  // 6. Le correcteur retrouve la copie et lit les réponses INTÉGRALES.
  await page.context().clearCookies();
  await loginAsAdmin(page);
  const adminCopy = await page.request.get(`/api/admin/submissions/${submission.submissionId}`);
  expect(adminCopy.status()).toBe(200);
  const adminBody = (await adminCopy.json()) as any;
  expect(adminBody.answers[q1]).toBe(LONG_ANSWER);
  expect(adminBody.answers[q2]).toBe(SHORT_ANSWER);
  // Le corrigé type est visible par l'admin, jamais par le candidat.
  expect(adminBody.exam.parts[0].questions[0].modelAnswer).toBe(SECRET);

  await page.goto(`/admin/submissions/${submission.submissionId}`);
  await expect(page.getByRole("heading", { name: /Réponses du candidat/ })).toBeVisible();
  await expect(page.locator(`#q-${q1}`)).toBeVisible();

  // 7. Correction conforme au barème puis publication contrôlée.
  //    showResults reste false : la copie passe GRADED sans publier de note.
  const corrected = await page.request.post(
    `/api/admin/submissions/${submission.submissionId}/correct`,
    { data: { partScores: FULL_MANUAL_SCORES, observations: "Correction QA #482" } },
  );
  expect(corrected.status(), await corrected.text()).toBe(200);
  const graded = (await corrected.json()) as any;
  expect(graded.submission.status).toBe("GRADED");
  expect(graded.submission.partScores).toEqual(FULL_MANUAL_SCORES);
  expect(graded.submission.totalScore).toBe(57);
  expect(graded.submission.finalScore).toBe(95);

  await withE2eDb(async (prisma) => {
    const session = await prisma.examSession.findUnique({
      where: { id: submission.submissionId },
      select: { status: true, scorePart2: true, finalScore: true },
    });
    expect(session?.status).toBe("GRADED");
    expect(session?.scorePart2).toBe(27); // note manuelle de la partie OPEN
    expect(session?.finalScore).toBe(95);
  });

  // 8. Le candidat voit la correction disponible, mais AUCUNE note ni corrigé.
  await page.context().clearCookies();
  await loginAsCandidate(page);
  const afterGrading = await page.request.get(`/api/user/results/${submission.submissionId}`);
  expect(afterGrading.status()).toBe(200);
  const afterBody = await afterGrading.json();
  expect(afterBody.status).toBe("GRADED");
  expect(afterBody.score).toBeNull();
  expect(afterBody.finalScore).toBeNull();
  expect(afterBody.passed).toBeNull();
  expect(afterBody.partScores).toEqual([]);
  expect(JSON.stringify(afterBody)).not.toContain(SECRET);
});

test("négatifs : obligatoire vide, clé inconnue, trop-long, doublon, correction invalide", async ({
  page,
}) => {
  // `next dev` compile à froid les routes (≈ 50 s ici) : garder une marge.
  test.setTimeout(300_000);
  const exam = await configureOpenManualExam(page);
  const [q1, q2, q3] = exam.parts[0].questions.map((question) => question.id);
  await startAsCandidate(page, exam.id);

  const base = {
    [q1]: LONG_ANSWER,
    [q2]: SHORT_ANSWER,
    [q3]: "", // facultative vide acceptée
  };

  const missingRequired = await page.request.post(`/api/exams/${exam.id}/submit`, {
    data: { answers: { [q1]: SHORT_ANSWER, [q3]: "" } },
  });
  expect(missingRequired.status()).toBe(422);
  expect((await missingRequired.json()).code).toBe("INCOMPLETE_REQUIRED");

  const unknownKey = await page.request.post(`/api/exams/${exam.id}/submit`, {
    data: { answers: { ...base, "q-fantome": "réponse" } },
  });
  expect(unknownKey.status()).toBe(400);

  const tooLong = await page.request.post(`/api/exams/${exam.id}/submit`, {
    data: { answers: { ...base, [q1]: "x".repeat(20_001) } },
  });
  expect(tooLong.status()).toBe(400);
  const rawBody = await tooLong.text();
  expect(rawBody).not.toContain("xxxx"); // pas de troncature silencieuse

  await withE2eDb(async (prisma) => {
    const session = await prisma.examSession.findFirst({
      where: { examId: exam.id },
      select: { status: true, answers: true, submittedAt: true },
    });
    expect(session?.status).toBe("IN_PROGRESS");
    expect(session?.submittedAt).toBeNull();
    // Le schéma déclare `answers @default("{}")` : une copie non soumise
    // n'a aucun contenu, mais l'objet vide est légitime.
    expect(Object.keys((session?.answers as Record<string, unknown>) ?? {}).length).toBe(0);
  });

  const accepted = await page.request.post(`/api/exams/${exam.id}/submit`, {
    data: { answers: base },
  });
  expect(accepted.status(), await accepted.text()).toBe(201);
  const { submissionId } = (await accepted.json()) as { submissionId: string };
  const duplicate = await page.request.post(`/api/exams/${exam.id}/submit`, {
    data: { answers: base },
  });
  expect(duplicate.status()).toBe(200);
  expect((await duplicate.json()).replayed).toBe(true);
  await withE2eDb(async (prisma) => {
    expect(
      await prisma.examSession.count({ where: { examId: exam.id } }),
    ).toBe(1);
  });

  await page.context().clearCookies();
  await loginAsAdmin(page);
  for (const [label, scores] of [
    ["note au-dessus du barème", { ...FULL_MANUAL_SCORES, "1": 31 }],
    ["clé de partie inconnue", { ...FULL_MANUAL_SCORES, "99": 5 }],
    ["correction partielle", { "1": 27 }],
  ] as const) {
    const refused = await page.request.post(
      `/api/admin/submissions/${submissionId}/correct`,
      { data: { partScores: scores } },
    );
    expect(refused.status(), label).toBe(400);
  }
  await withE2eDb(async (prisma) => {
    const session = await prisma.examSession.findUnique({
      where: { id: submissionId },
      select: { status: true, gradedAt: true },
    });
    expect(session?.status).toBe("PENDING_REVIEW"); // rien n'est publié
    expect(session?.gradedAt).toBeNull();
  });
});
