import { NextResponse } from "next/server";

import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { getStorage, MAX_READ_URL_TTL_SECONDS, normalizeReadUrlTtl } from "@/lib/storage";

/**
 * Image de profil servie par une URL STABLE (`/api/user/avatar/image`).
 *
 * Le navigateur ne manipule jamais d'URL signée : celle-ci est générée côté
 * serveur à chaque requête, à partir de la clé persistée sur l'utilisateur.
 * L'image ne peut donc pas « expirer » dans un onglet resté ouvert, et aucun
 * polling côté client n'est nécessaire.
 *
 * La session est vérifiée serveur : une photo n'est jamais publique et la clé
 * de stockage n'est jamais exposée au navigateur.
 */
export async function GET(request: Request): Promise<NextResponse> {
  const session = await getCurrentUser(request);
  if (!session) {
    return NextResponse.json({ error: "Non autorisé" }, { status: 401 });
  }

  const user = await prisma.user.findUnique({
    where: { id: session.id },
    select: { avatarKey: true },
  });
  if (!user?.avatarKey) {
    return NextResponse.json({ error: "Photo de profil absente" }, { status: 404 });
  }

  try {
    const url = await getStorage().getSignedUrl(
      user.avatarKey,
      normalizeReadUrlTtl(MAX_READ_URL_TTL_SECONDS),
    );
    return NextResponse.redirect(url, {
      status: 307,
      headers: {
        "Cache-Control": "private, no-store, max-age=0",
        "Referrer-Policy": "no-referrer",
      },
    });
  } catch {
    return NextResponse.json({ error: "Photo indisponible" }, { status: 500 });
  }
}
