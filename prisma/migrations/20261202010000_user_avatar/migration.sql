-- Photo de profil : clé StoredObject purpose=avatar (additif, non destructif)
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "avatarKey" TEXT;
