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
