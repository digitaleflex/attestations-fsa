import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { AttestationType, AttestationStatus } from "@prisma/client";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth";
import { resolveDocumentAccess } from "@/lib/documents/access";
import { privateNoStoreHeaders } from "@/lib/http-cache";

// Schéma de validation des paramètres
const QuerySchema = z.object({
  status: z.nativeEnum(AttestationStatus).optional().or(z.literal("all")),
  type: z.nativeEnum(AttestationType).optional().or(z.literal("all")),
  cursor: z.string().min(1).max(64).optional(),
  limit: z.coerce.number().min(1).max(100).optional(),
});

interface AttestationStats {
  total: number;
  validated: number;
  pending: number;
  rejected: number;
}

interface AttestationWithFormation {
  id: string;
  sessionId?: string | null;
  formationId: string | null;
  status: string;
  type: string;
  code: string;
  formation: { id: string; name: string; category?: string } | null;
  fullName: string;
  birthDate: Date;
  issuedAt: Date;
  startDate: Date;
  endDate: Date;
  certificationScore: number | null;
  certificationMention: string | null;
  certificationObservations: string | null;
  stageScore: number | null;
  stageHours: number | null;
  stageObservations: string | null;
  isLocked?: boolean;
  lockReason?: string | null;
}

interface SessionWithExam {
  id: string;
  status: string;
  exam: {
    formationId: string | null;
    showResults: boolean;
  };
}

export async function GET(request: Request) {
  try {
    const user = await getCurrentUser(request);
    if (!user) {
      return NextResponse.json(
        { error: "Non autorisé" },
        { status: 401, headers: privateNoStoreHeaders() },
      );
    }

    const userId = user.id;

    // Validation avec Zod (Sécurité Totale)
    const url = new URL(request.url);
    const params = QuerySchema.safeParse({
      status: url.searchParams.get("status") || undefined,
      type: url.searchParams.get("type") || undefined,
      limit: url.searchParams.get("limit") || undefined,
      cursor: url.searchParams.get("cursor") || undefined,
    });

    if (!params.success) {
      return NextResponse.json(
        { error: "Paramètres invalides", details: params.error.format() },
        { status: 400, headers: privateNoStoreHeaders() },
      );
    }

    const { status: statusParam, type: typeParam, limit, cursor } = params.data;
    // Page bornée côté serveur (#489) : 100 par défaut comme au maximum.
    // Les statistiques validé/en attente/refusé dépendent du verrouillage
    // calculé par document : la page couvre donc l'ensemble réaliste pour
    // garder des compteurs exacts, et borne les cas pathologiques.
    const take = limit ?? 100;

    // Mapping des Enums
    const status =
      statusParam && statusParam !== "all"
        ? (statusParam as AttestationStatus)
        : undefined;
    const type =
      typeParam && typeParam !== "all"
        ? (typeParam as AttestationType)
        : undefined;

    // Trois lectures indépendantes en parallèle (#489) : documents bornés
    // avec sélection explicite (pas de ligne complète), statut d'identité,
    // sessions officielles bornées avec sélection explicite.
    const [attestations, owner, sessions] = await Promise.all([
      prisma.attestation.findMany({
        where: {
          userId: userId,
          ...(status ? { status } : {}),
          ...(type ? { type } : {}),
        },
        select: {
          id: true,
          sessionId: true,
          formationId: true,
          status: true,
          type: true,
          code: true,
          fullName: true,
          birthDate: true,
          issuedAt: true,
          startDate: true,
          endDate: true,
          certificationScore: true,
          certificationMention: true,
          certificationObservations: true,
          stageScore: true,
          stageHours: true,
          stageObservations: true,
          formation: {
            select: {
              id: true,
              name: true,
              category: true,
            },
          },
        },
        // Ordre déterministe exigé par la pagination par curseur.
        orderBy: [{ issuedAt: "desc" }, { id: "desc" }],
        ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
        take,
      }),
      // #documents — l'identité vérifiée conditionne le déverrouillage de TOUS
      // les documents du candidat, y compris ceux sans session d'examen.
      prisma.user.findUnique({
        where: { id: userId },
        select: { identityStatus: true },
      }),
      prisma.examSession.findMany({
        where: {
          userId: userId,
          exam: { type: "OFFICIAL" },
        },
        select: {
          id: true,
          status: true,
          exam: {
            select: {
              formationId: true,
              showResults: true,
            },
          },
        },
        orderBy: { startedAt: "desc" },
        take: 100,
      }),
    ]);

    // Index des sessions : explicite d'abord, puis repli par formation
    // (session OFFICIAL la plus récente, `startedAt` décroissant).
    const sessionIndex = (() => {
      const byId = new Map<string, SessionWithExam>();
      const byFormation = new Map<string, SessionWithExam>();
      for (const session of sessions as unknown as SessionWithExam[]) {
        byId.set(session.id, session);
        const formationId = session.exam.formationId;
        if (formationId && !byFormation.has(formationId)) {
          byFormation.set(formationId, session);
        }
      }
      return { byId, byFormation };
    })();

    // Mapper les attestations avec l'état de verrouillage calculé en mémoire
    const enhancedAttestations = (attestations as unknown as AttestationWithFormation[]).map((att) => {
      // Index O(1) au lieu d'un double `.find` O(A×S) par document (#489).
      const sessionById = sessionIndex.byId.get(att.sessionId ?? "");
      const session =
        sessionById ??
        (att.sessionId
          ? null
          : (sessionIndex.byFormation.get(att.formationId ?? "") ?? null));

      const access = resolveDocumentAccess({
        attestation: att,
        session: session as never,
        identityStatus: owner?.identityStatus,
      });
      const isLocked = !access.attestation.unlocked;
      const isPublic = (att.status === "VALIDATED" || att.status === "CLAIMED") && !isLocked;

      // Whitelist explicite : le `...att` exposait les champs probants même
      // sur une attestation verrouillée (scores, mention, sceau, clé et hash
      // PDF, code réel). Seules les données d'affichage sortent de cette route.
      return {
        id: att.id,
        // Sécurité : masquer le code officiel si l'attestation n'est pas prête.
        code: isPublic ? att.code : "••••-••••-••••",
        status: att.status,
        type: att.type,
        formation: att.formation,
        fullName: att.fullName,
        birthDate: att.birthDate,
        issuedAt: att.issuedAt,
        startDate: att.startDate,
        endDate: att.endDate,
        isLocked,
        lockReason: isLocked ? access.attestation.reason : null,
        // Champs probants : uniquement sur un document déverrouillé.
        ...(isLocked
          ? {}
          : {
              certificationScore: att.certificationScore,
              certificationMention: att.certificationMention,
              certificationObservations: att.certificationObservations,
              stageScore: att.stageScore,
              stageHours: att.stageHours,
              stageObservations: att.stageObservations,
            }),
      };
    });

    // Calcul des statistiques (en mémoire) - Type Safe
    const stats: AttestationStats = {
      total: attestations.length,
      validated: enhancedAttestations.filter(
        (a) => a.status === "VALIDATED" && !a.isLocked,
      ).length,
      pending: enhancedAttestations.filter(
        (a) =>
          a.status === "PENDING" || (a.status === "VALIDATED" && a.isLocked),
      ).length,
      rejected: enhancedAttestations.filter((a) => a.status === "REJECTED")
        .length,
    };

    return NextResponse.json(
      {
        attestations: enhancedAttestations,
        stats,
        nextCursor:
          attestations.length === take
            ? attestations[attestations.length - 1].id
            : null,
      },
      { headers: privateNoStoreHeaders() },
    );
  } catch (error: unknown) {
    console.error("Erreur attestations user:", error);
    return NextResponse.json(
      {
        error: "Erreur lors de la récupération des attestations",
      },
      { status: 500, headers: privateNoStoreHeaders() },
    );
  }
}
