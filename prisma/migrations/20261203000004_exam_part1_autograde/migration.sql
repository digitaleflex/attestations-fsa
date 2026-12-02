-- Correction manuelle de la Partie 1 (QCM) par examen.
-- Additif uniquement : défaut TRUE = comportement historique conservé.
ALTER TABLE "Exam" ADD COLUMN IF NOT EXISTS "part1AutoGrade" BOOLEAN NOT NULL DEFAULT TRUE;
