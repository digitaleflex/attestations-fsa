import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import { notifyAllAdmins } from "@/lib/notifications";
import { z } from "zod";

// Seuls les champs d'identité verrouillés peuvent faire l'objet d'une demande
// depuis le profil. Les autres champs restent modifiables directement.
const CorrectionRequestSchema = z.object({
  field: z.enum(["fullName", "birthDate", "birthPlace"]),
  newValue: z.string().trim().min(1, "La nouvelle valeur est requise"),
  attestationId: z.string().optional(),
  reason: z.string().max(500).optional(),
});

/**
 * La date est saisie en français (JJ/MM/AAAA) dans le formulaire, mais le
 * canal de correction la stocke en ISO : `new Date()` côté admin doit pouvoir
 * la lire sans ambiguïté (25/12/1990 n'est pas parsable en JS).
 */
function normalizeNewValue(field: string, raw: string): string | null {
  const value = raw.trim();
  if (!value) return null;
  if (field !== "birthDate") return value;

  const french = value.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (french) {
    const [, day, month, year] = french;
    const d = new Date(Number(year), Number(month) - 1, Number(day), 12);
    if (
      d.getFullYear() !== Number(year) ||
      d.getMonth() !== Number(month) - 1 ||
      d.getDate() !== Number(day)
    ) {
      return null;
    }
    return `${year}-${month}-${day}`;
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  return Number.isNaN(new Date(value).getTime()) ? null : value;
}

export async function POST(req: Request) {
  try {
    // ✅ FIX: Use Better Auth instead of custom cookie check
    const user = await getCurrentUser(req);
    if (!user) {
      return NextResponse.json(
        { error: "Non autorisé - Authentification requise" },
        { status: 401 }
      );
    }

    const body = await req.json();
    const parse = CorrectionRequestSchema.safeParse(body);

    if (!parse.success) {
      return NextResponse.json(
        { error: "Entrée invalide", details: parse.error.issues },
        { status: 400 }
      );
    }

    const { field, newValue: rawValue, attestationId, reason } = parse.data;
    const newValue = normalizeNewValue(field, rawValue);
    if (!newValue) {
      return NextResponse.json(
        { error: "Valeur invalide. Vérifiez la saisie (date au format JJ/MM/AAAA)." },
        { status: 400 }
      );
    }

    // L'ancienne valeur est lue côté serveur, jamais fournie par le client :
    // le journal d'audit de l'administrateur doit refléter la donnée réelle.
    const current = await prisma.user.findUnique({
      where: { id: user.id },
      select: { name: true, birthDate: true, birthPlace: true },
    });
    const oldValue =
      field === "fullName"
        ? current?.name ?? ""
        : field === "birthDate"
          ? current?.birthDate
            ? current.birthDate.toISOString().slice(0, 10)
            : ""
          : current?.birthPlace ?? "";

    // Créer la demande de correction dans le canal unifié Reclamation (type CORRECTION)
    const reclamation = await prisma.reclamation.create({
      data: {
        userId: user.id,
        type: "CORRECTION",
        subject: `Correction de ${field}`,
        message: reason ?? `Demande de correction du champ ${field}`,
        field,
        oldValue,
        newValue,
        reason,
        attestationId,
        status: "PENDING",
      },
    });

    // Notifier les administrateurs de la nouvelle demande (lien vers le
    // domaine des attestations concernées par l'identité corrigée). Les
    // erreurs de notification sont absorbées par `notifyAllAdmins` : la
    // demande du candidat reste créée et la réponse au candidat inchangée.
    await notifyAllAdmins({
      type: "GENERAL",
      title: "Nouvelle demande de correction de profil",
      message:
        "Un candidat a demandé la correction d'une donnée d'identité de son profil. La demande est en attente de traitement.",
      link: "/admin/attestations",
    });

    return NextResponse.json({
      success: true,
      message: "Demande de correction envoyée !",
      data: reclamation,
    });
  } catch (error) {
    console.error("[POST /api/user/profile/correction ERROR]", error);
    return NextResponse.json(
      { error: "Erreur lors de la création de la demande" },
      { status: 500 }
    );
  }
}
