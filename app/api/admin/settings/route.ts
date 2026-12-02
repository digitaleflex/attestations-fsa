import { NextResponse, NextRequest } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getAdminUser } from '@/lib/auth';
import { createAuditLog } from '@/lib/audit';
import { applyRateLimit } from '@/lib/rate-limit';
import { z } from 'zod';

const emailField = z.string().trim().max(255).refine(
  (v) => v === "" || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v),
  { message: "Adresse e-mail invalide" },
).optional();

const urlField = z.string().trim().max(2000).optional();

// PATCH partiel : chaque champ est optionnel, mais quand il est fourni il
// est validé (e-mail, cible >= 0, URL). Les clés inconnues sont ignorées.
const SettingsPatchSchema = z.object({
  id: z.string().min(1, "ID requis pour la mise à jour"),
  institutionName: z.string().trim().min(1).max(255).optional(),
  institutionLogo: urlField,
  instructorName: z.string().trim().max(255).optional(),
  instructorTitle: z.string().trim().max(255).optional(),
  location: z.string().trim().max(255).optional(),
  signatureUrl: urlField,
  supportEmail: emailField,
  replyTo: emailField,
  targetInscriptions: z.coerce.number().int().min(0).max(1000000).optional(),
  targetAttestations: z.coerce.number().int().min(0).max(1000000).optional(),
  targetValidations: z.coerce.number().int().min(0).max(1000000).optional(),
});

export async function GET(request: Request) {
  try {
    const adminUser = await getAdminUser(request);
    if (!adminUser) {
      return NextResponse.json({ message: "Non autorisé" }, { status: 401 });
    }

    // On récupère les réglages (il n'y en a qu'un seul en général)
    let settings = await prisma.settings.findFirst();

    if (!settings) {
      // Si pas de réglages, on en crée un par défaut
      settings = await prisma.settings.create({
        data: {
          institutionName: "Ferme Agro-Piscicole Cité St André",
          instructorName: "Directeur Technique",
          instructorTitle: "Responsable des Formations",
          supportEmail: "contact@fermestandre.com",
          targetInscriptions: 500,
          targetAttestations: 300,
          targetValidations: 450
        }
      });
    }

    return NextResponse.json(settings);
  } catch (error) {
    console.error("[SETTINGS_GET_ERROR]", error);
    return NextResponse.json({ message: "Erreur serveur" }, { status: 500 });
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const adminUser = await getAdminUser(request);
    if (!adminUser) {
      return NextResponse.json({ message: "Non autorisé" }, { status: 401 });
    }

    // 🛡️ Rate limiting - Protection contre modifications excessives
    const rateLimit = await applyRateLimit(request, 'adminSettings');
    if (!rateLimit.allowed && rateLimit.response) {
      return rateLimit.response;
    }

    // Référentiel unique : même e-mail par défaut que le schéma Prisma.
    const body = await request.json();
    const parse = SettingsPatchSchema.safeParse(body);
    if (!parse.success) {
      return NextResponse.json(
        { message: "Paramètres invalides", details: parse.error.issues },
        { status: 400 },
      );
    }
    const { id, ...data } = parse.data;

    const updated = await prisma.settings.update({
      where: { id },
      data
    });

    // Audit log
    if (adminUser) {
      await createAuditLog({
        userId: adminUser.id, // Comme c'est une action globale, on lie à l'admin (qui est aussi un User dans ce système pour simplifier)
        action: 'SETTINGS_UPDATED',
        resource: 'SYSTEM_SETTINGS',
        resourceId: id,
        newValue: {
          changes: data,
          adminName: adminUser.name
        },
        ipAddress: request.headers.get("x-forwarded-for") || "unknown"
      });
    }

    return NextResponse.json(updated);
  } catch (error) {
    console.error("[SETTINGS_PATCH_ERROR]", error);
    return NextResponse.json({ message: "Erreur lors de la mise à jour" }, { status: 500 });
  }
}
