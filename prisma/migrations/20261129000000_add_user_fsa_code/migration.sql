-- Code FSA personnel du candidat + suivi des rappels.
-- Migration ADDITIVE : colonnes nullables / à défaut, aucune donnée existante touchée.
-- Les comptes existants ne reçoivent AUCUN code ni e-mail ici : l'attribution
-- aux comptes existants est une décision séparée (simulation d'abord).

ALTER TABLE "User"
  ADD COLUMN "fsaCode" TEXT,
  ADD COLUMN "fsaCodeSentAt" TIMESTAMP(3),
  ADD COLUMN "fsaCodeRemindersSent" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "fsaCodeLastReminderAt" TIMESTAMP(3),
  ADD COLUMN "fsaCodeConfirmedAt" TIMESTAMP(3);

CREATE UNIQUE INDEX "User_fsaCode_key" ON "User"("fsaCode");

-- Séquence DÉDIÉE : la numérotation des attestations (attestation_code_seq)
-- reste continue, sans trou créé par les inscriptions.
CREATE SEQUENCE IF NOT EXISTS user_fsa_code_seq
  START WITH 1
  INCREMENT BY 1
  NO MINVALUE
  NO MAXVALUE
  CACHE 1;
