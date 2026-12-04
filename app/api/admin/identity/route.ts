import { NextResponse } from "next/server";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getAdminUser } from "@/lib/auth";
import { getStorage } from "@/lib/storage";
import { DEFAULT_READ_URL_TTL_SECONDS } from "@/lib/storage/keys";

// GET /api/admin/identity?status=PENDING|NOT_SUBMITTED|VERIFIED|REJECTED
// `NOT_SUBMITTED` est un filtre d'affichage, pas un statut en base : ce sont
// des comptes PENDING qui n'ont jamais déposé de pièce.
export async function GET(request: Request) {
  try {
    const admin = await getAdminUser(request);
    if (!admin) return NextResponse.json({ error: "Non autorisé" }, { status: 401 });
    const { searchParams } = new URL(request.url);
    const requestedStatus = (searchParams.get("status") || "PENDING").toUpperCase();
    const notSubmitted = requestedStatus === "NOT_SUBMITTED";
    const status = notSubmitted ? "PENDING" : requestedStatus;
    const allowed = ["PENDING", "VERIFIED", "REJECTED"];
    if (!allowed.includes(status)) {
      return NextResponse.json({ error: "Statut invalide" }, { status: 400 });
    }
    const q = (searchParams.get("q") || "").trim();
    // Le statut par défaut en base est PENDING : « À vérifier » ne contient
    // que les vrais dépôts, et « Non soumis » le complément exact. Aucun
    // compte n'apparaît dans les deux files à la fois.
    const where: Prisma.UserWhereInput = { identityStatus: status };
    if (status === "PENDING") {
      where.identitySubmittedAt = notSubmitted ? null : { not: null };
    }
    if (q) {
      where.OR = [
        { name: { contains: q, mode: "insensitive" } },
        { email: { contains: q, mode: "insensitive" } },
      ];
    }
    const [total, users] = await Promise.all([
      prisma.user.count({ where }),
      prisma.user.findMany({
        where,
        orderBy: notSubmitted ? { createdAt: "asc" } : { identitySubmittedAt: "asc" },
        take: 100,
        select: {
          id: true,
          name: true,
          email: true,
          birthDate: true,
          birthPlace: true,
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
      }),
    ]);
    const storage = getStorage();
    const rows = await Promise.all(
      users.map(async (u) => {
        let previewUrl: string | null = null;
        let previewError = false;
        const hasDocument = !!u.identityDocKey;
        if (hasDocument) {
          try {
            previewUrl = await storage.getSignedUrl(u.identityDocKey as string, DEFAULT_READ_URL_TTL_SECONDS);
          } catch {
            previewUrl = null;
            previewError = true;
          }
        }
        // La clé de stockage reste interne : l'admin ne reçoit qu'une URL
        // signée à durée courte, jamais un identifiant réutilisable.
        return {
          id: u.id,
          name: u.name,
          email: u.email,
          birthDate: u.birthDate,
          birthPlace: u.birthPlace,
          addressStreet: u.addressStreet,
          addressCity: u.addressCity,
          addressCountry: u.addressCountry,
          identityDocType: u.identityDocType,
          identityStatus: u.identityStatus,
          identitySubmittedAt: u.identitySubmittedAt,
          identityVerifiedAt: u.identityVerifiedAt,
          identityRejectReason: u.identityRejectReason,
          previewUrl,
          hasDocument,
          previewError,
        };
      })
    );
    return NextResponse.json({ users: rows, count: rows.length, total });
  } catch (e) {
    console.error("[ADMIN_IDENTITY_LIST_ERROR]", e);
    return NextResponse.json({ error: "Erreur serveur" }, { status: 500 });
  }
}
