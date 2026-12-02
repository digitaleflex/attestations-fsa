import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getAdminUser } from "@/lib/auth";
import { getStorage } from "@/lib/storage";
import { DEFAULT_READ_URL_TTL_SECONDS } from "@/lib/storage/keys";

// GET /api/admin/identity?status=PENDING — file de vérification
export async function GET(request: Request) {
  try {
    const admin = await getAdminUser(request);
    if (!admin) return NextResponse.json({ error: "Non autorisé" }, { status: 401 });
    const { searchParams } = new URL(request.url);
    const status = (searchParams.get("status") || "PENDING").toUpperCase();
    const allowed = ["PENDING", "VERIFIED", "REJECTED"];
    if (!allowed.includes(status)) {
      return NextResponse.json({ error: "Statut invalide" }, { status: 400 });
    }
    const users = await prisma.user.findMany({
      where: { identityStatus: status },
      orderBy: { identitySubmittedAt: "asc" },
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
    });
    const storage = getStorage();
    const rows = await Promise.all(
      users.map(async (u) => {
        let previewUrl: string | null = null;
        if (u.identityDocKey) {
          try {
            previewUrl = await storage.getSignedUrl(u.identityDocKey, DEFAULT_READ_URL_TTL_SECONDS);
          } catch {
            previewUrl = null;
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
        };
      })
    );
    return NextResponse.json({ users: rows, count: rows.length });
  } catch (e) {
    console.error("[ADMIN_IDENTITY_LIST_ERROR]", e);
    return NextResponse.json({ error: "Erreur serveur" }, { status: 500 });
  }
}
