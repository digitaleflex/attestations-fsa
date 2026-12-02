-- Vérification d'identité : adresse structurée + pièce CNI/CIP/Acte (additif, non destructif)
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "addressStreet" TEXT;
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "addressCity" TEXT;
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "addressCountry" TEXT DEFAULT 'Bénin';
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "identityDocType" TEXT;
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "identityDocKey" TEXT;
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "identityStatus" TEXT NOT NULL DEFAULT 'PENDING';
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "identitySubmittedAt" TIMESTAMP(3);
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "identityVerifiedAt" TIMESTAMP(3);
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "identityRejectReason" TEXT;

CREATE INDEX IF NOT EXISTS "User_identityStatus_idx" ON "User"("identityStatus");
