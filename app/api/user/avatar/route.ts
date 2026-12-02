import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import { applyRateLimit } from "@/lib/rate-limit";
import { getStorage } from "@/lib/storage";
import { DEFAULT_READ_URL_TTL_SECONDS } from "@/lib/storage/keys";
import {
  requireOwnedObject,
  unregisterStoredObject,
} from "@/lib/storage/registry";
import { getStorage as getStorageDriver } from "@/lib/storage";

const AvatarSchema = z.object({
  avatarKey: z
    .string()
    .trim()
    .min(1, "Photo requise")
    .regex(/^avatars\//, "Clé de photo invalide")
    .max(220),
});

// GET /api/user/avatar — photo de profil (URL signée courte)
export async function GET(request: Request) {
  try {
    const session = await getCurrentUser(request);
    if (!session) return NextResponse.json({ error: "Non autorisé" }, { status: 401 });
    const user = await prisma.user.findUnique({
      where: { id: session.id },
      select: { avatarKey: true },
    });
    if (!user?.avatarKey) return NextResponse.json({ avatarKey: null, avatarUrl: null });
    const url = await getStorage().getSignedUrl(user.avatarKey, DEFAULT_READ_URL_TTL_SECONDS);
    return NextResponse.json({ avatarKey: user.avatarKey, avatarUrl: url, expiresIn: DEFAULT_READ_URL_TTL_SECONDS });
  } catch {
    return NextResponse.json({ error: "Erreur serveur" }, { status: 500 });
  }
}

// PATCH /api/user/avatar — changer sa photo (clé purpose=avatar possédée)
export async function PATCH(request: Request) {
  try {
    const session = await getCurrentUser(request);
    if (!session) return NextResponse.json({ error: "Non autorisé" }, { status: 401 });
    const rate = await applyRateLimit(request, "upload");
    if (!rate.allowed) return rate.response;
    const body = await request.json();
    const parse = AvatarSchema.safeParse(body);
    if (!parse.success) {
      return NextResponse.json({ error: "Données invalides", details: parse.error.issues }, { status: 400 });
    }
    try {
      const owned = await requireOwnedObject(parse.data.avatarKey, { userId: session.id, isAdmin: false });
      if (owned.purpose !== "avatar") {
        return NextResponse.json({ error: "Photo invalide (usage inattendu)" }, { status: 400 });
      }
    } catch {
      return NextResponse.json({ error: "Fichier non trouvé ou ne vous appartient pas." }, { status: 400 });
    }
    const previous = await prisma.user.findUnique({ where: { id: session.id }, select: { avatarKey: true } });
    await prisma.user.update({ where: { id: session.id }, data: { avatarKey: parse.data.avatarKey } });
    const { createAuditLog } = await import("@/lib/audit");
    await createAuditLog({
      userId: session.id,
      action: "AVATAR_UPDATED",
      resource: "User",
      resourceId: session.id,
      newValue: { avatarKey: parse.data.avatarKey },
      ipAddress: request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? null,
    });
    // Nettoyage : l'ancienne photo ne sert plus, on libère le stockage.
    if (previous?.avatarKey && previous.avatarKey !== parse.data.avatarKey) {
      try {
        await getStorageDriver().delete(previous.avatarKey);
        await unregisterStoredObject(previous.avatarKey);
      } catch {
        // Non bloquant : l'ancienne photo expirera via retentionUntil.
      }
    }
    const url = await getStorage().getSignedUrl(parse.data.avatarKey, DEFAULT_READ_URL_TTL_SECONDS);
    return NextResponse.json({ message: "Photo mise à jour", avatarKey: parse.data.avatarKey, avatarUrl: url });
  } catch (e) {
    console.error("[AVATAR_PATCH_ERROR]", e);
    return NextResponse.json({ error: "Erreur serveur" }, { status: 500 });
  }
}

// DELETE /api/user/avatar — retirer sa photo
export async function DELETE(request: Request) {
  try {
    const session = await getCurrentUser(request);
    if (!session) return NextResponse.json({ error: "Non autorisé" }, { status: 401 });
    const current = await prisma.user.findUnique({ where: { id: session.id }, select: { avatarKey: true } });
    await prisma.user.update({ where: { id: session.id }, data: { avatarKey: null } });
    const { createAuditLog: createAvatarAuditLog } = await import("@/lib/audit");
    await createAvatarAuditLog({
      userId: session.id,
      action: "AVATAR_DELETED",
      resource: "User",
      resourceId: session.id,
      ipAddress: request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? null,
    });
    if (current?.avatarKey) {
      try {
        await getStorageDriver().delete(current.avatarKey);
        await unregisterStoredObject(current.avatarKey);
      } catch {
        // Non bloquant.
      }
    }
    return NextResponse.json({ message: "Photo supprimée" });
  } catch {
    return NextResponse.json({ error: "Erreur serveur" }, { status: 500 });
  }
}
