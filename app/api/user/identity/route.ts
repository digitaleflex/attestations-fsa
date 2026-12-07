import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import { applyRateLimitByUser } from "@/lib/rate-limit";
import { createAuditLog } from "@/lib/audit";
import { getStorage } from "@/lib/storage";
import { DEFAULT_READ_URL_TTL_SECONDS } from "@/lib/storage/keys";
import { requireOwnedObject } from "@/lib/storage/registry";
import {
  IdentitySubmitSchema,
  canPassOfficial,
} from "@/lib/identity";

// GET /api/user/identity — statut de vérification d'identité
export async function GET(request: Request) {
  try {
    const session = await getCurrentUser(request);
    if (!session) return NextResponse.json({ error: "Non autorisé" }, { status: 401 });
    const user = await prisma.user.findUnique({
      where: { id: session.id },
      select: {
        addressStreet: true,
        addressCity: true,
        addressCountry: true,
        identityDocType: true,
        identityDocKey: true,
        identityStatus: true,
        identitySubmittedAt: true,
        identityVerifiedAt: true,
        identityRejectReason: true,
      },
    });
    if (!user) return NextResponse.json({ error: "Utilisateur non trouvé" }, { status: 404 });
    let previewUrl: string | null = null;
    if (user.identityDocKey) {
      try {
        previewUrl = await getStorage().getSignedUrl(user.identityDocKey, DEFAULT_READ_URL_TTL_SECONDS);
      } catch {
        previewUrl = null;
      }
    }
    return NextResponse.json({
      ...user,
      canPassOfficial: canPassOfficial(user.identityStatus),
      previewUrl,
      expiresIn: DEFAULT_READ_URL_TTL_SECONDS,
    });
  } catch (e) {
    console.error("[IDENTITY_GET_ERROR]", e);
    return NextResponse.json({ error: "Erreur serveur" }, { status: 500 });
  }
}

// PATCH /api/user/identity — dépôt adresse + pièce CNI/CIP/Acte
export async function PATCH(request: Request) {
  try {
    const session = await getCurrentUser(request);
    if (!session) return NextResponse.json({ error: "Non autorisé" }, { status: 401 });

    // Quota DÉDIÉ par utilisateur (et non le seau `internship` à 3/h par IP,
    // partagé avec les candidatures de stage et saturé par les réessais ou
    // les IP partagées des cybercafés).
    const rate = await applyRateLimitByUser(request, session.id, "identitySubmit");
    if (!rate.allowed) return rate.response;

    const body = await request.json();
    const parse = IdentitySubmitSchema.safeParse(body);
    if (!parse.success) {
      return NextResponse.json({ error: "Données invalides", details: parse.error.issues }, { status: 400 });
    }

    const current = await prisma.user.findUnique({
      where: { id: session.id },
      select: { identityStatus: true },
    });
    if (current?.identityStatus === "VERIFIED") {
      return NextResponse.json(
        { error: "Identité déjà vérifiée. Utilisez une demande de correction." },
        { status: 403 }
      );
    }

    // La clé doit appartenir à l'utilisateur et être de purpose identity.
    let ownedChecksum: string | null = null;
    try {
      const owned = await requireOwnedObject(parse.data.identityDocKey, { userId: session.id, isAdmin: false });
      if (owned.purpose !== "identity") {
        return NextResponse.json({ error: "Pièce d'identité invalide (usage inattendu)" }, { status: 400 });
      }
      ownedChecksum = owned.checksum;
    } catch {
      return NextResponse.json({ error: "Fichier non trouvé ou ne vous appartient pas. Re-téléversez votre pièce." }, { status: 400 });
    }

    // #448 — anti-fraude : même pièce (checksum) déjà utilisée par un autre compte.
    if (ownedChecksum) {
      const duplicate = await prisma.storedObject.findFirst({
        where: {
          checksum: ownedChecksum,
          purpose: "identity",
          NOT: { ownerUserId: session.id },
        },
        select: { id: true, ownerUserId: true },
      });
      if (duplicate) {
        await createAuditLog({
          userId: session.id,
          action: "IDENTITY_SUBMIT",
          resource: "User",
          resourceId: session.id,
          newValue: { duplicate: true, checksum: ownedChecksum.slice(0, 16) },
          ipAddress: request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? null,
        });
        return NextResponse.json(
          { error: "Doublon détecté", code: "IDENTITY_DUPLICATE", message: "Cette pièce est déjà liée à un autre dossier. Vérification manuelle requise." },
          { status: 409 },
        );
      }
    }

    const updated = await prisma.user.update({
      where: { id: session.id },
      data: {
        addressStreet: parse.data.addressStreet,
        addressCity: parse.data.addressCity,
        addressCountry: parse.data.addressCountry,
        identityDocType: parse.data.identityDocType,
        identityDocKey: parse.data.identityDocKey,
        identityStatus: "PENDING",
        identitySubmittedAt: new Date(),
        identityVerifiedAt: null,
        identityRejectReason: null,
      },
      select: {
        addressStreet: true,
        addressCity: true,
        identityDocType: true,
        identityStatus: true,
        identitySubmittedAt: true,
      },
    });

    await createAuditLog({
      userId: session.id,
      action: "IDENTITY_SUBMIT",
      resource: "User",
      resourceId: session.id,
      newValue: { identityDocType: parse.data.identityDocType },
      ipAddress: request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? null,
    });

    return NextResponse.json({ message: "Pièce transmise. Vérification en cours sous 48h.", ...updated });
  } catch (e) {
    console.error("[IDENTITY_SUBMIT_ERROR]", e);
    return NextResponse.json({ error: "Erreur serveur" }, { status: 500 });
  }
}
