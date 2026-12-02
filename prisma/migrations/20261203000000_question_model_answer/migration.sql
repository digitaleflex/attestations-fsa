-- Corrigé type : gestion + visualisation admin, jamais exposé candidat.
-- Additif uniquement : colonnes NULL, aucun backfill, aucune suppression.
ALTER TABLE "Question" ADD COLUMN IF NOT EXISTS "modelAnswer" TEXT;
ALTER TABLE "Question" ADD COLUMN IF NOT EXISTS "gradingNotes" TEXT;
