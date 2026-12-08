import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth";
import { applyRateLimit } from "@/lib/rate-limit";
import { sanitizeInput } from "@/lib/sanitization";
import { CANDIDATE_PAGE_SIZE } from "@/lib/exams/dashboard-queries";
import { privateNoStoreHeaders } from "@/lib/http-cache";

// Schéma de validation pour une candidature
const InternshipApplicationSchema = z.object({
  university: z.string().min(2, "L’université est requise").optional(),
  level: z.string().min(2, "Le niveau est requis").optional(),
  position: z.string().min(2, "Le poste souhaité est requis"),
  // #264 — seules les URLs https sont autorisées (pas javascript:, file:, data:).
  cvUrl: z
    .string()
    .url("URL du CV invalide")
    .refine((url) => url.startsWith("https://"), "L'URL du CV doit utiliser HTTPS")
    .optional()
    .or(z.literal("")),
  message: z
    .string()
    .min(10, "La motivation doit contenir au moins 10 caractères")
    .optional(),
});

// GET /api/user/internships - Récupérer les candidatures de l'utilisateur
export async function GET(request: Request) {
  try {
    const userSession = await getCurrentUser(request);
    if (!userSession) {
      return NextResponse.json(
        { error: "Non autorisé - Connexion requise" },
        { status: 401, headers: privateNoStoreHeaders() },
      );
    }

    const userId = userSession.id;

    // Page bornée côté serveur (#489) : 25 par défaut, 100 au maximum.
    // Le filtre de statut est appliqué côté serveur pour rester exact avec
    // la pagination ; les compteurs restent globaux quel que soit le filtre.
    const searchParams = new URL(request.url).searchParams;
    const parsed = z
      .object({
        limit: z.coerce.number().min(1).max(100).optional(),
        cursor: z.string().min(1).max(64).optional(),
        status: z.enum(["PENDING", "REVIEWING", "ACCEPTED", "REJECTED"]).optional(),
      })
      .safeParse({
        limit: searchParams.get("limit") || undefined,
        cursor: searchParams.get("cursor") || undefined,
        status: searchParams.get("status") || undefined,
      });
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Paramètres invalides" },
        { status: 400, headers: privateNoStoreHeaders() },
      );
    }
    const limit = parsed.data.limit ?? CANDIDATE_PAGE_SIZE;
    const cursor = parsed.data.cursor ?? null;
    const statusFilter = parsed.data.status ?? null;

    // Liste paginée avec sélection explicite + compteurs globaux exacts en
    // base, indépendants de la page affichée.
    const applications = await prisma.internshipRequest.findMany({
      where: { userId: userId, ...(statusFilter ? { status: statusFilter } : {}) },
      select: {
        id: true,
        position: true,
        university: true,
        level: true,
        status: true,
        createdAt: true,
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      take: limit,
    });
    // `groupBy` est mal typé sur le client étendu : agrégation SQL directe,
    // une ligne par statut, quel que soit le volume des candidatures.
    const statusCounts = await prisma.$queryRaw<
      Array<{ status: string; count: number | bigint }>
    >(Prisma.sql`
      SELECT "status" AS status, COUNT(*)::integer AS count
      FROM "InternshipRequest"
      WHERE "userId" = ${userId}
      GROUP BY "status"
    `);

    const countOf = (status: string) =>
      Number(statusCounts.find((row) => row.status === status)?.count ?? 0);
    const stats = {
      total: statusCounts.reduce((sum, row) => sum + Number(row.count), 0),
      pending: countOf("PENDING"),
      inReview: countOf("REVIEWING"),
      accepted: countOf("ACCEPTED"),
      rejected: countOf("REJECTED"),
    };

    return NextResponse.json(
      {
        applications,
        stats,
        nextCursor:
          applications.length === limit
            ? applications[applications.length - 1].id
            : null,
      },
      { headers: privateNoStoreHeaders() },
    );
  } catch (error: unknown) {
    console.error("Erreur stages user:", error);
    return NextResponse.json(
      {
        error: "Erreur lors de la récupération des candidatures",
      },
      { status: 500, headers: privateNoStoreHeaders() },
    );
  }
}

// POST /api/user/internships - Postuler à un stage
export async function POST(request: Request) {
  try {
    const userSession = await getCurrentUser(request);
    if (!userSession) {
      return NextResponse.json(
        { error: "Non autorisé - Connexion requise" },
        { status: 401, headers: privateNoStoreHeaders() },
      );
    }

    const userId = userSession.id;

    // Rate limiting - 3 candidatures par heure par utilisateur
    const rateLimit = await applyRateLimit(request, "internship");
    if (!rateLimit.allowed && rateLimit.response) {
      const ip = request.headers.get("x-forwarded-for") || "unknown";
      console.warn(
        `[SECURITY] Rate limit exceeded for internship application from user ${userId}, IP: ${ip}`,
      );
      return rateLimit.response;
    }

    const body = await request.json();
    const parse = InternshipApplicationSchema.safeParse(body);

    if (!parse.success) {
      return NextResponse.json(
        {
          message: "Données invalides",
          details: parse.error.issues,
        },
        { status: 400, headers: privateNoStoreHeaders() },
      );
    }

    const { university, level, position, cvUrl, message } = parse.data;

    // Récupérer les infos de l'utilisateur pour pré-remplir la demande
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { name: true, email: true, phone: true },
    });

    if (!user) {
      return NextResponse.json(
        { error: "Utilisateur non trouvé" },
        { status: 404, headers: privateNoStoreHeaders() },
      );
    }

    // Créer la candidature
    const application = await prisma.internshipRequest.create({
      data: {
        userId: userId,
        fullName: user.name || "Candidat Anonyme",
        email: user.email || "",
        phone: user.phone || "",
        university: university ? sanitizeInput(university) : university,
        level: level ? sanitizeInput(level) : level,
        position: sanitizeInput(position),
        cvUrl: cvUrl || null,
        message: message ? sanitizeInput(message) : message,
        status: "PENDING",
      },
    });

    return NextResponse.json(
      {
        message: "Candidature soumise avec succès",
        application,
      },
      { status: 201, headers: privateNoStoreHeaders() },
    );
  } catch (error: unknown) {
    console.error("Erreur candidature stage:", error);
    return NextResponse.json(
      {
        error: "Erreur lors de la soumission de la candidature",
      },
      { status: 500, headers: privateNoStoreHeaders() },
    );
  }
}
