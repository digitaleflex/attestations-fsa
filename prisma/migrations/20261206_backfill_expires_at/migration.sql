-- Backfill `expiresAt` des sessions ouvertes historiques (NULL).
--
-- Contexte : les sessions créées avant #318 n'ont pas d'échéance
-- (`expiresAt = NULL` = « non expirable ») et les sessions IN_PROGRESS
-- restent donc ouvertes indéfiniment si le candidat ne soumet jamais.
--
-- Migration STRICTEMENT additive et idempotente :
--   * aucun DROP, aucun TRUNCATE, aucune suppression ;
--   * seuls les `expiresAt IS NULL` des sessions encore ouvertes
--     (`IN_PROGRESS`, `PENDING`) adossées à un examen à durée positive sont
--     recalculés (`startedAt + duration`) ;
--   * ré-exécutable sans effet (les lignes déjà renseignées sont exclues) ;
--   * les sessions adossées à un examen sans durée (`duration <= 0`) ou
--     déjà terminales conservent `NULL` (comportement historique inchangé).

UPDATE "ExamSession" AS s
SET "expiresAt" = s."startedAt" + (e."duration" || ' seconds')::interval
FROM "Exam" AS e
WHERE s."examId" = e."id"
  AND s."expiresAt" IS NULL
  AND s."status" IN ('IN_PROGRESS', 'PENDING')
  AND e."duration" > 0;
