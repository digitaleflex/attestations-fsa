-- AlterTable
ALTER TABLE "Contact" ADD COLUMN IF NOT EXISTS "formationId" TEXT;

-- AddForeignKey
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'Contact_formationId_fkey') THEN
    ALTER TABLE "Contact" ADD CONSTRAINT "Contact_formationId_fkey"
      FOREIGN KEY ("formationId") REFERENCES "Formation"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

-- CreateIndex
CREATE INDEX IF NOT EXISTS "Contact_formationId_idx" ON "Contact"("formationId");
CREATE INDEX IF NOT EXISTS "Contact_category_createdAt_idx" ON "Contact"("category", "createdAt");

-- Backfill: extract formation ID embedded in message " (ID: <uuid>)"
UPDATE "Contact"
SET "formationId" = substring("message" from '\(ID: ([0-9a-f-]{36})\)')
WHERE "category" = 'FORMATION_INSCRIPTION'
  AND "formationId" IS NULL
  AND "message" ~ '\(ID: [0-9a-f-]{36}\)';

-- Backfill: match by subject "Inscription formation: <name>"
UPDATE "Contact" c
SET "formationId" = f.id
FROM "Formation" f
WHERE c."category" = 'FORMATION_INSCRIPTION'
  AND c."formationId" IS NULL
  AND c."subject" = 'Inscription formation: ' || f.name;
