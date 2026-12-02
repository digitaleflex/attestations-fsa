-- Dispense de vérification d'identité par examen (défaut : exigée).
-- Additif uniquement : colonne NOT NULL avec défaut TRUE = comportement
-- historique conservé pour tous les examens existants.
ALTER TABLE "Exam" ADD COLUMN IF NOT EXISTS "requireIdentityVerification" BOOLEAN NOT NULL DEFAULT TRUE;
