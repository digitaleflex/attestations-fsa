-- Soumission : distingue les questions obligatoires des facultatives.
-- Additif uniquement : défaut VRAI, aucun changement pour les questions existantes.
ALTER TABLE "Question" ADD COLUMN IF NOT EXISTS "isRequired" BOOLEAN NOT NULL DEFAULT true;
