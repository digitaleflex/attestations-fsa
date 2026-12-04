import { NextResponse } from "next/server";

import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { getStorage } from "@/lib/storage";

/**
 * Image de profil servie par une URL STABLE (`/api/user/avatar/image`).
 *
 * Les OCTETS sont lus côté serveur et renvoyés depuis NOTRE origine. Une
 * redirection 307 vers une URL signée du bucket serait bloquée par le CSP
 * `img-src 'self' data: blob:` : l'image ne s'affichait jamais, alors que
 * l'upload et l'enregistrement en base réussissaient. Elle exposait en plus
 * l'URL signée au navigateur.
 *
 * La session est vérifiée serveur : une photo n'est jamais publique et la clé
 * de stockage n'est jamais exposée au navigateur.
 */

const CONTENT_TYPES: Readonly<Record<string, string>> = {
  ".jpg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
};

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
    const bytes = await getStorage().get(user.avatarKey);
    const extension = /\.[a-z0-9]+$/i.exec(user.avatarKey)?.[0]?.toLowerCase() ?? "";

    return new NextResponse(new Uint8Array(bytes), {
      status: 200,
      headers: {
        "Content-Type": CONTENT_TYPES[extension] ?? "application/octet-stream",
        "Cache-Control": "private, no-store, max-age=0",
        "Referrer-Policy": "no-referrer",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    console.error(
      "[AVATAR_IMAGE_ERROR]",
      error instanceof Error ? error.message : String(error),
    );
    return NextResponse.json({ error: "Photo indisponible" }, { status: 500 });
  }
}
