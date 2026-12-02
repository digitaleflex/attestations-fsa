-- Dispenses par examen : vérification d'identité + correction auto Partie 1.
-- Additif uniquement : colonnes NOT NULL avec défaut TRUE = comportements
-- historiques conservés pour tous les examens existants.
-- FALSE = dispense explicite décidée par l'admin pour UN examen.
ALTER TABLE "Exam" ADD COLUMN IF NOT EXISTS "requireIdentityVerification" BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE "Exam" ADD COLUMN IF NOT EXISTS "part1AutoGrade" BOOLEAN NOT NULL DEFAULT TRUE;
