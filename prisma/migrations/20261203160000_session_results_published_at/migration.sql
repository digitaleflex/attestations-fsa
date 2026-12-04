-- Publication des notes et du corrigé par copie (bouton admin « Publier les notes »).
-- Additif uniquement : colonne NULL, aucun backfill — aucune copie n'est publiée
-- implicitement par cette migration.
ALTER TABLE "ExamSession" ADD COLUMN IF NOT EXISTS "resultsPublishedAt" TIMESTAMP(3);
