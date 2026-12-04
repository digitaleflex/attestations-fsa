/**
 * Lectures SQL dédiées au tableau de bord candidat (issue #475).
 *
 * Objectif : ne jamais transférer la colonne `answers` (potentiellement
 * volumineuse) pour construire un aperçu, et remplacer les lectures
 * `findMany` complètes de sessions par :
 *   - UNE requête Prisma bornée et sélectionnée explicitement (l'historique
 *     affiché, voir `app/api/user/dashboard-data/route.ts`) ;
 *   - des agrégations SQL côté serveur pour les compteurs (une ligne
 *     transférée, quelle que soit la taille de l'historique) ;
 *   - une extraction JSONB ciblée du seul `_customBareme.totalMax` utile au
 *     calcul de `maxScore` des sessions affichées ;
 *   - un `DISTINCT ON` pour le verrouillage des attestations (au plus une
 *     ligne par formation au lieu de toutes les sessions de la formation).
 *
 * Le détail complet d'une soumission (`answers`) reste chargé uniquement par
 * la page autorisée `/api/user/results/[id]` : ce module ne lit jamais
 * `answers` en entier.
 */
import { Prisma, type PrismaClient } from "@prisma/client";

/**
 * Le client exporté par `lib/prisma.ts` est étendu (`$extends`) : il ne porte
 * pas `$on` et n'est donc pas assignable à `PrismaClient` entier. Ces helpers
 * n'utilisent que `$queryRaw` — on demande structurellement ce minimal.
 */
export type RawQueryClient = Pick<PrismaClient, "$queryRaw">;

/** Valeurs par défaut quand aucune ligne n'est renvoyée (base vide / mock). */
const EMPTY_STATS = {
  totalExams: 0,
  totalMockExams: 0,
  examsPassed: 0,
  mockExamsPassed: 0,
  averageRaw: 0,
};

export interface DashboardSessionStats {
  /** Sessions OFFICIAL corrigées et publiées — toutes dates confondues. */
  totalExams: number;
  /** Sessions MOCK corrigées et publiées — toutes dates confondues. */
  totalMockExams: number;
  /** Parmi totalExams, celles dont le pourcentage atteint passingScore. */
  examsPassed: number;
  /** Parmi totalMockExams, celles dont le pourcentage atteint passingScore. */
  mockExamsPassed: number;
  /** Moyenne arrondie à l'unité des pourcentages OFFICIAL corrigés. */
  averageScore: number;
}

interface StatsRow {
  totalExams: number | bigint | null;
  totalMockExams: number | bigint | null;
  examsPassed: number | bigint | null;
  mockExamsPassed: number | bigint | null;
  averageRaw: number | null;
}

function toNumber(value: number | bigint | null | undefined): number {
  if (typeof value === "bigint") return Number(value);
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

/**
 * Compteurs d'aperçu calculés en SQL : une seule ligne remontée au serveur,
 * indépendamment du nombre de sessions de l'historique.
 *
 * La règle métier est strictement celle de `lib/exams/scoring.ts` :
 *  - `isCorrected`  -> statut COMPLETED ou GRADED ;
 *  - `showResults !== false` -> résultats non masqués ;
 *  - `resolveExamMax` -> somme des parties actives, puis totalPoints, puis 100 ;
 *  - `resolveSessionFinalScore` -> finalScore si > 0, sinon
 *    computeFinalScore(totalScore, resolveExamMax(exam)) ;
 *  - `isPassed` -> pourcentage >= passingScore (défaut 65).
 */
export async function getDashboardSessionStats(
  prisma: RawQueryClient,
  userId: string,
): Promise<DashboardSessionStats> {
  const rows = await prisma.$queryRaw<StatsRow[]>(Prisma.sql`
    WITH base AS (
      SELECT
        s."finalScore" AS final_score,
        s."totalScore" AS total_score,
        e."passingScore" AS passing_score,
        e."type" AS exam_type,
        CASE
          WHEN (
            (CASE WHEN e."part1Enabled" IS FALSE THEN 0 ELSE COALESCE(e."part1Points", 0) END)
          + (CASE WHEN e."part2Enabled" IS FALSE THEN 0 ELSE COALESCE(e."part2Points", 0) END)
          + (CASE WHEN e."part3Enabled" IS FALSE THEN 0 ELSE COALESCE(e."part3Points", 0) END)
          ) > 0
          THEN (
            (CASE WHEN e."part1Enabled" IS FALSE THEN 0 ELSE COALESCE(e."part1Points", 0) END)
          + (CASE WHEN e."part2Enabled" IS FALSE THEN 0 ELSE COALESCE(e."part2Points", 0) END)
          + (CASE WHEN e."part3Enabled" IS FALSE THEN 0 ELSE COALESCE(e."part3Points", 0) END)
          )
          ELSE CASE WHEN COALESCE(e."totalPoints", 0) > 0 THEN e."totalPoints" ELSE 100 END
        END::double precision AS max_points
      FROM "ExamSession" s
      JOIN "Exam" e ON e."id" = s."examId"
      WHERE s."userId" = ${userId}
        AND s."status" IN ('COMPLETED', 'GRADED')
        AND (
          e."showResults" IS NOT FALSE
          OR s."resultsPublishedAt" IS NOT NULL
        )
    ),
    scored AS (
      SELECT
        exam_type,
        COALESCE(passing_score, 65) AS passing_score,
        CASE
          WHEN final_score > 0 THEN round(final_score::numeric, 2)::double precision
          ELSE round(
            (total_score / NULLIF(max_points, 0) * 100)::numeric, 2
          )::double precision
        END AS percentage
      FROM base
    )
    SELECT
      COUNT(*) FILTER (WHERE exam_type = 'OFFICIAL')::integer AS "totalExams",
      COUNT(*) FILTER (WHERE exam_type = 'MOCK')::integer AS "totalMockExams",
      COUNT(*) FILTER (WHERE exam_type = 'OFFICIAL' AND percentage >= passing_score)::integer AS "examsPassed",
      COUNT(*) FILTER (WHERE exam_type = 'MOCK' AND percentage >= passing_score)::integer AS "mockExamsPassed",
      COALESCE(AVG(percentage) FILTER (WHERE exam_type = 'OFFICIAL'), 0)::double precision AS "averageRaw"
    FROM scored
  `);

  const row = rows[0] ?? EMPTY_STATS;
  return {
    totalExams: toNumber(row.totalExams),
    totalMockExams: toNumber(row.totalMockExams),
    examsPassed: toNumber(row.examsPassed),
    mockExamsPassed: toNumber(row.mockExamsPassed),
    averageScore: Math.round(toNumber(row.averageRaw)),
  };
}

/**
 * Extrait UNIQUEMENT `_customBareme.totalMax` pour les sessions affichées.
 * La colonne JSON complète (`answers`, qui contient toutes les réponses) n'est
 * jamais lue ici : seul un scalaire par session remonte, et uniquement pour
 * les identifiants explicitement passés (la page bornée de l'historique).
 */
export async function getCustomBaremeMaxScores(
  prisma: RawQueryClient,
  sessionIds: string[],
): Promise<Map<string, number>> {
  if (sessionIds.length === 0) return new Map();
  const rows = await prisma.$queryRaw<Array<{ id: string; totalMax: number | bigint | null }>>(
    Prisma.sql`
      SELECT s."id" AS id,
             (s."answers"->'_customBareme'->>'totalMax')::double precision AS "totalMax"
      FROM "ExamSession" s
      WHERE s."id" IN (${Prisma.join(sessionIds)})
        AND jsonb_typeof(s."answers") = 'object'
        AND jsonb_typeof(s."answers"->'_customBareme') = 'object'
        AND jsonb_typeof(s."answers"->'_customBareme'->'totalMax') = 'number'
    `,
  );
  const result = new Map<string, number>();
  for (const row of rows) {
    // `??` historique : une valeur 0 est une valeur explicite, on ne retombe
    // sur `resolveExamMax` que si la clé est absente.
    if (row.totalMax !== null && row.totalMax !== undefined) {
      result.set(row.id, toNumber(row.totalMax));
    }
  }
  return result;
}

/**
 * Verrouillage des attestations : pour chaque formation, la session OFFICIAL
 * la plus récente (`startedAt DESC`) détermine `showResults`, exactement comme
 * le faisait le troisième `examSession.findMany` de la route. Une seule ligne
 * par formation est transférée, et aucune colonne de session n'est lue.
 */
export async function getAttestationShowResults(
  prisma: RawQueryClient,
  userId: string,
  formationIds: string[],
): Promise<Map<string, { showResults: boolean; status: string }>> {
  if (formationIds.length === 0) return new Map();
  const rows = await prisma.$queryRaw<Array<{ formationId: string; showResults: boolean; status: string }>>(
    Prisma.sql`
      SELECT DISTINCT ON (e."formationId")
             e."formationId" AS "formationId",
             e."showResults" AS "showResults",
             s."status" AS "status"
      FROM "ExamSession" s
      JOIN "Exam" e ON e."id" = s."examId"
      WHERE s."userId" = ${userId}
        AND e."type" = 'OFFICIAL'
        AND e."formationId" IS NOT NULL
        AND e."formationId" IN (${Prisma.join(formationIds)})
      ORDER BY e."formationId", s."startedAt" DESC
    `,
  );
  const result = new Map<string, { showResults: boolean; status: string }>();
  for (const row of rows) {
    if (row.formationId) {
      result.set(row.formationId, {
        showResults: row.showResults !== false,
        status: row.status,
      });
    }
  }
  return result;
}

/** Taille de page par défaut des listes candidat (issue #489). */
export const CANDIDATE_PAGE_SIZE = 25;

/**
 * Compteurs globaux de la liste « Mes examens » (issue #489).
 *
 * Miroir SQL exact des règles de `app/api/user/exams/route.ts` :
 * - `displayStatus` : COMPLETED si corrigé, SUBMITTED si PENDING_REVIEW,
 *   IN_PROGRESS sinon (les PENDING_REVIEW ne sont comptées dans aucune
 *   des trois clés, comme côté route) ;
 * - `finalScore` : `finalScore` si > 0 sinon `totalScore / maxPoints * 100`,
 *   arrondi à 2 décimales (`round2`) ;
 * - `maxScore` : `_customBareme.totalMax` puis somme des parties actives,
 *   puis `totalPoints`, puis 100 (`resolveExamMax`) ;
 * - `passed` : corrigé ET visible ET pourcentage >= passingScore (65 défaut).
 *
 * Une seule ligne transférée, quel que soit le volume de l'historique.
 */
export interface UserExamsListStats {
  total: number;
  completed: number;
  inProgress: number;
  available: number;
  passed: number;
}

export async function getUserExamsListStats(
  prisma: RawQueryClient,
  userId: string,
  type: "OFFICIAL" | "MOCK" | null,
): Promise<UserExamsListStats> {
  const typeFilter = type ? Prisma.sql`AND e."type" = ${type}` : Prisma.sql``;
  const rows = await prisma.$queryRaw<
    Array<{
      sessions: number | bigint;
      completed: number | bigint;
      inProgress: number | bigint;
      passed: number | bigint;
      available: number | bigint;
    }>
  >(Prisma.sql`
    WITH mine AS (
      SELECT
        s."status" AS status,
        s."finalScore" AS final_score,
        s."totalScore" AS total_score,
        s."resultsPublishedAt" AS pub,
        e."showResults" AS show_results,
        COALESCE(e."passingScore", 65) AS passing_score,
        COALESCE(
          (s."answers"->'_customBareme'->>'totalMax')::double precision,
          CASE
            WHEN (
              (CASE WHEN e."part1Enabled" IS FALSE THEN 0 ELSE COALESCE(e."part1Points", 0) END)
            + (CASE WHEN e."part2Enabled" IS FALSE THEN 0 ELSE COALESCE(e."part2Points", 0) END)
            + (CASE WHEN e."part3Enabled" IS FALSE THEN 0 ELSE COALESCE(e."part3Points", 0) END)
            ) > 0
            THEN (
              (CASE WHEN e."part1Enabled" IS FALSE THEN 0 ELSE COALESCE(e."part1Points", 0) END)
            + (CASE WHEN e."part2Enabled" IS FALSE THEN 0 ELSE COALESCE(e."part2Points", 0) END)
            + (CASE WHEN e."part3Enabled" IS FALSE THEN 0 ELSE COALESCE(e."part3Points", 0) END)
            )
            ELSE CASE WHEN COALESCE(e."totalPoints", 0) > 0 THEN e."totalPoints" ELSE 100 END
          END::double precision
        ) AS max_points
      FROM "ExamSession" s
      JOIN "Exam" e ON e."id" = s."examId"
      WHERE s."userId" = ${userId}
      ${typeFilter}
    ),
    scored AS (
      SELECT
        status,
        passing_score,
        CASE
          WHEN final_score > 0 THEN round(final_score::numeric, 2)::double precision
          ELSE round((total_score / NULLIF(max_points, 0) * 100)::numeric, 2)::double precision
        END AS percentage,
        (
          (show_results IS TRUE OR pub IS NOT NULL)
          AND status IN ('COMPLETED', 'GRADED')
        ) AS visible
      FROM mine
    )
    SELECT
      (SELECT COUNT(*) FROM mine)::integer AS sessions,
      (SELECT COUNT(*) FROM mine WHERE status IN ('COMPLETED', 'GRADED'))::integer AS completed,
      (SELECT COUNT(*) FROM mine WHERE status NOT IN ('COMPLETED', 'GRADED', 'PENDING_REVIEW'))::integer AS "inProgress",
      (SELECT COUNT(*) FROM scored WHERE visible AND percentage >= passing_score)::integer AS passed,
      (
        SELECT COUNT(*)
        FROM "Exam" e
        WHERE e."status" IN ('SCHEDULED', 'PUBLISHED')
        ${type ? Prisma.sql`AND e."type" = ${type}` : Prisma.sql``}
        AND NOT EXISTS (
          SELECT 1 FROM "ExamSession" s
          WHERE s."userId" = ${userId} AND s."examId" = e."id"
        )
        AND (
          e."type" = 'MOCK'
          OR EXISTS (
            SELECT 1 FROM "ExamEnrollment" en
            WHERE en."userId" = ${userId} AND en."examId" = e."id" AND en."status" = 'ACTIVE'
          )
        )
      )::integer AS available
  `);
  const row = rows[0];
  const completed = toNumber(row?.completed);
  const inProgress = toNumber(row?.inProgress);
  const available = toNumber(row?.available);
  const sessions = toNumber(row?.sessions);
  return {
    // La liste combine sessions puis examens disponibles : le total couvre
    // aussi les PENDING_REVIEW, comptées nulle part ailleurs (parité route).
    total: sessions + available,
    completed,
    inProgress,
    available,
    passed: toNumber(row?.passed),
  };
}

/**
 * Compteurs globaux de la liste « Mes résultats » (issue #489).
 *
 * Miroir SQL de `app/api/user/results/route.ts`, y compris les contrats
 * délicats : `averageScore` vaut `null` (jamais 0 fabriqué) sans note
 * publiée, `bestScore` vaut 0 dans ce cas, et les examens `showResults=false`
 * restent invisibles aux compteurs même corrigés.
 */
export interface UserResultsStats {
  totalExams: number;
  correctedExams: number;
  passedExams: number;
  failedExams: number;
  pendingReview: number;
  averageScore: number | null;
  bestScore: number;
}

export async function getUserResultsStats(
  prisma: RawQueryClient,
  userId: string,
): Promise<UserResultsStats> {
  const rows = await prisma.$queryRaw<
    Array<{
      totalExams: number | bigint;
      correctedExams: number | bigint;
      passedExams: number | bigint;
      failedExams: number | bigint;
      pendingReview: number | bigint;
      averageScore: number | null;
      bestScore: number | null;
    }>
  >(Prisma.sql`
    WITH mine AS (
      SELECT
        s."status" AS status,
        s."finalScore" AS final_score,
        s."totalScore" AS total_score,
        s."resultsPublishedAt" AS pub,
        e."showResults" AS show_results,
        COALESCE(e."passingScore", 65) AS passing_score,
        COALESCE(
          (s."answers"->'_customBareme'->>'totalMax')::double precision,
          CASE
            WHEN (
              (CASE WHEN e."part1Enabled" IS FALSE THEN 0 ELSE COALESCE(e."part1Points", 0) END)
            + (CASE WHEN e."part2Enabled" IS FALSE THEN 0 ELSE COALESCE(e."part2Points", 0) END)
            + (CASE WHEN e."part3Enabled" IS FALSE THEN 0 ELSE COALESCE(e."part3Points", 0) END)
            ) > 0
            THEN (
              (CASE WHEN e."part1Enabled" IS FALSE THEN 0 ELSE COALESCE(e."part1Points", 0) END)
            + (CASE WHEN e."part2Enabled" IS FALSE THEN 0 ELSE COALESCE(e."part2Points", 0) END)
            + (CASE WHEN e."part3Enabled" IS FALSE THEN 0 ELSE COALESCE(e."part3Points", 0) END)
            )
            ELSE CASE WHEN COALESCE(e."totalPoints", 0) > 0 THEN e."totalPoints" ELSE 100 END
          END::double precision
        ) AS max_points
      FROM "ExamSession" s
      JOIN "Exam" e ON e."id" = s."examId"
      WHERE s."userId" = ${userId}
    ),
    scored AS (
      SELECT
        status,
        passing_score,
        CASE
          WHEN final_score > 0 THEN round(final_score::numeric, 2)::double precision
          ELSE round((total_score / NULLIF(max_points, 0) * 100)::numeric, 2)::double precision
        END AS percentage,
        (
          (show_results IS TRUE OR pub IS NOT NULL)
          AND status IN ('COMPLETED', 'GRADED')
        ) AS visible
      FROM mine
    )
    SELECT
      (SELECT COUNT(*) FROM mine)::integer AS "totalExams",
      (SELECT COUNT(*) FROM mine WHERE status IN ('COMPLETED', 'GRADED'))::integer AS "correctedExams",
      (SELECT COUNT(*) FROM scored WHERE visible AND percentage >= passing_score)::integer AS "passedExams",
      (SELECT COUNT(*) FROM scored WHERE visible AND percentage < passing_score)::integer AS "failedExams",
      (SELECT COUNT(*) FROM mine WHERE status = 'PENDING_REVIEW')::integer AS "pendingReview",
      (SELECT round(AVG(percentage)) FROM scored WHERE visible)::double precision AS "averageScore",
      (SELECT COALESCE(MAX(percentage), 0) FROM scored WHERE visible)::double precision AS "bestScore"
  `);
  const row = rows[0];
  return {
    totalExams: toNumber(row?.totalExams),
    correctedExams: toNumber(row?.correctedExams),
    passedExams: toNumber(row?.passedExams),
    failedExams: toNumber(row?.failedExams),
    pendingReview: toNumber(row?.pendingReview),
    averageScore: row?.averageScore == null ? null : Math.round(row.averageScore),
    bestScore: toNumber(row?.bestScore),
  };
}

/**
 * Barèmes personnalisés complets des sessions affichées (issue #489).
 *
 * Seul le chemin JSONB `answers._customBareme` est extrait : les réponses
 * rédigées par les candidats ne transitent jamais par les listes.
 */
export async function getCustomBaremes(
  prisma: RawQueryClient,
  sessionIds: string[],
): Promise<Map<string, { totalMax?: number; maxPart1?: number; maxPart2?: number; maxPart3?: number }>> {
  const result = new Map<string, { totalMax?: number; maxPart1?: number; maxPart2?: number; maxPart3?: number }>();
  if (sessionIds.length === 0) return result;
  const rows = await prisma.$queryRaw<Array<{ id: string; bareme: unknown }>>(
    Prisma.sql`
      SELECT s."id" AS id,
             s."answers"->'_customBareme' AS "bareme"
      FROM "ExamSession" s
      WHERE s."id" IN (${Prisma.join(sessionIds)})
        AND jsonb_typeof(s."answers"->'_customBareme') = 'object'
    `,
  );
  for (const row of rows) {
    if (row.id && row.bareme !== null && typeof row.bareme === "object") {
      result.set(row.id, row.bareme as Record<string, number>);
    }
  }
  return result;
}

/**
 * Scores par partie des sessions affichées (issue #489).
 *
 * Seul le chemin JSONB `answers._partScores` est extrait : les réponses
 * rédigées par les candidats ne transitent jamais par les listes. La
 * validation du contenu reste dans `readPartScores` (`lib/exams/scoring.ts`).
 */
export async function getStoredPartScores(
  prisma: RawQueryClient,
  sessionIds: string[],
): Promise<Map<string, unknown>> {
  const result = new Map<string, unknown>();
  if (sessionIds.length === 0) return result;
  const rows = await prisma.$queryRaw<Array<{ id: string; partScores: unknown }>>(
    Prisma.sql`
      SELECT s."id" AS id,
             s."answers"->'_partScores' AS "partScores"
      FROM "ExamSession" s
      WHERE s."id" IN (${Prisma.join(sessionIds)})
        AND jsonb_typeof(s."answers"->'_partScores') = 'object'
    `,
  );
  for (const row of rows) {
    if (row.id && row.partScores !== null && row.partScores !== undefined) {
      result.set(row.id, row.partScores);
    }
  }
  return result;
}
