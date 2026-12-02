-- Note de stage optionnelle par examen (défaut : non attribuée).
-- Additif uniquement : colonne NOT NULL avec défaut FALSE.
-- FALSE = pas de note de stage (champ masqué en correction, 0 stocké,
-- rien affiché au candidat) ; TRUE = note sur 20 en correction manuelle.
ALTER TABLE "Exam" ADD COLUMN IF NOT EXISTS "internshipEnabled" BOOLEAN NOT NULL DEFAULT FALSE;
