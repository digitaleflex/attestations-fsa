-- Suivi des rappels de confirmation d'adresse e-mail.
-- Migration ADDITIVE : une colonne à défaut et une colonne nullable, aucune donnée touchée.
ALTER TABLE "User"
  ADD COLUMN "emailVerifyRemindersSent" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "emailVerifyLastReminderAt" TIMESTAMP(3);
