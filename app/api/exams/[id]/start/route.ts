import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getAdminUser, getCurrentUser } from "@/lib/auth";
import { createAuditLog } from "@/lib/audit";
import { hasOpened, lockedPayload } from "@/lib/exams/time";
import { canStart, isSessionTerminal } from "@/lib/exams/session-status";
import {
  checkExamEligibility,
  enrollmentForbiddenResponse,
} from "@/lib/exams/eligibility";
import { applyRateLimitByUser } from "@/lib/rate-limit";

/**
 * POST /api/exams/[id]/start
 * Démarre une session d'examen pour l'utilisateur connecté
 */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const user = await getCurrentUser(request);
    if (!user) {
      return NextResponse.json({ error: "Non autorisé" }, { status: 401 });
    }

    // #256 — le démarrage était le seul point d'entrée du flux examen sans
    // limite : une boucle de reconquête ne créait qu'une session (upsert) mais
    // saturait l'API et l'audit. Borné par IP ET par utilisateur.
    const rateLimit = await applyRateLimitByUser(
      request,
      user.id,
      "examStart",
    );
    if (!rateLimit.allowed) return rateLimit.response;

    const adminUser = await getAdminUser(request);

    const { id: examId } = await params;

    // 1. Vérifier si l'examen existe et est publié
    const exam = await prisma.exam.findUnique({
      where: { id: examId },
      select: {
        id: true,
        status: true,
        duration: true,
        type: true,
        scheduledAt: true,
        opensOn: true,
      },
    });

    // #256 m9 — distinction explicite : 404 si l'examen n'existe pas, 423 s'il
    // existe mais n'est pas encore ouvert (jour J non atteint ou statut non
    // publiable). Avant ce lot, les deux cas répondaient 404.
    const now = new Date();
    if (!exam) {
      return NextResponse.json(
        { error: "Examen non trouvé" },
        { status: 404 },
      );
    }

    if (!hasOpened(exam, now)) {
      return NextResponse.json(lockedPayload(exam, now), { status: 423 });
    }

    const eligibility = await checkExamEligibility({
      userId: user.id,
      examId: exam.id,
      examType: exam.type,
      isAdmin: adminUser !== null,
    });
    if (!eligibility.eligible) {
      return enrollmentForbiddenResponse(eligibility);
    }

    // #256 m9 — plus de lazy-open ici : `start` ne bascule PLUS le statut d'un
    // examen. L'ouverture appartient au cron interne ; la disponibilité, elle,
    // n'exige pas le statut PUBLISHED (un SCHEDULED échu reste lançable).

    // 1.5 Vérifier si l'utilisateur est restreint à un examen spécifique
    const userRecord = await prisma.user.findUnique({
      where: { id: user.id },
      select: { examId: true, identityStatus: true },
    });

    if (!adminUser && userRecord?.examId && userRecord.examId !== examId) {
      return NextResponse.json(
        {
          error:
            "Accès restreint : Vous n'êtes pas autorisé à passer cet examen spécifique.",
        },
        { status: 403 },
      );
    }

    // 2. Vérifier si une session existe déjà
    const existingSession = await prisma.examSession.findFirst({
      where: {
        examId,
        userId: user.id,
      },
    });

    if (existingSession) {
      // Matrice partagée : seules IN_PROGRESS/PENDING sont reprenables.
      // ARCHIVED et EXPIRED sont terminaux (F14) ; les autres statuts bloqués
      // gardent leur code historique pour ne pas casser les candidats en cours.
      if (!canStart(existingSession.status)) {
        if (existingSession.status === "EXPIRED") {
          // #318 — Une session expirée ne peut pas être reprise.
          return NextResponse.json(
            {
              error: "Session expirée",
              status: existingSession.status,
            },
            { status: 400 },
          );
        }
        if (isSessionTerminal(existingSession.status)) {
          return NextResponse.json(
            {
              error: "Session terminée : impossible de reprendre cet examen.",
              status: existingSession.status,
            },
            { status: 409 },
          );
        }
        return NextResponse.json(
          {
            error: "Examen déjà soumis",
            status: existingSession.status,
          },
          { status: 400 },
        );
      }

      // Temps restant LU DEPUIS `expiresAt` (#318), l'unique source de vérité
      // partagée avec /submit et le cron. `startedAt + duration` n'est qu'un
      // repli pour les sessions historiques sans `expiresAt` : une `duration`
      // modifiée après /start ou une prolongation admin ne doivent pas être
      // ignorées ici. Une session `PENDING` (jamais démarrée, donc sans temps
      // consommé) sans `expiresAt` repart sur la durée pleine plutôt que 0,
      // qui déclencherait une auto-soumission immédiate à la reprise.
      const now = new Date();
      const storedDeadlineMs = existingSession.expiresAt?.getTime() ?? null;
      const fallbackDeadlineMs =
        existingSession.status === "PENDING" && storedDeadlineMs == null
          ? now.getTime() + exam.duration * 1000
          : new Date(existingSession.startedAt).getTime() + exam.duration * 1000;
      const deadlineMs = storedDeadlineMs ?? fallbackDeadlineMs;
      const remainingSeconds = Math.max(
        0,
        Math.ceil((deadlineMs - now.getTime()) / 1000),
      );

      // Rappel pièce d'identité : elle n'est pas exigée pour composer
      // (éligibilité), mais elle bloque l'attestation après correction.
      const identityReminder =
        exam.type === "OFFICIAL" &&
        userRecord?.identityStatus !== "VERIFIED";

      return NextResponse.json({
        message: "Session existante reprise",
        sessionId: existingSession.id,
        duration: remainingSeconds,
        status: existingSession.status,
        expiresAt: existingSession.expiresAt ?? null,
        ...(identityReminder
          ? {
              identityReminder: true,
              identityMessage:
                "Votre pièce d'identité n'est pas vérifiée : elle sera exigée pour recevoir votre attestation. Pensez à la soumettre depuis votre profil.",
            }
          : {}),
      });
    }

    // 3. Créer une nouvelle session — upsert transactionnel (anti-race #121) :
    //    deux POST /start simultanés ne peuvent plus créer deux sessions,
    //    la contrainte @@unique([userId, examId]) garantit une seule ligne.
    // #318 — `expiresAt` = startedAt + durée de l'examen (NULL si duration <= 0).
    const expiresAt = exam.duration > 0
      ? new Date(now.getTime() + exam.duration * 1000)
      : null;
    const session = await prisma.examSession.upsert({
      where: { userId_examId: { userId: user.id, examId } },
      create: {
        examId,
        userId: user.id,
        status: "IN_PROGRESS",
        startedAt: now,
        expiresAt,
        type: exam.type,
      },
      // Une session concurrente a pu être créée entre le findFirst et ici :
      // on la reprend telle quelle (elle est IN_PROGRESS, déjà vérifiée).
      update: {},
    });

    // Enregistrer le log d'audit
    await createAuditLog({
      userId: user.id,
      action: "EXAM_STARTED",
      resource: "EXAM",
      resourceId: examId,
      newValue: { sessionId: session.id, startedAt: session.startedAt },
      ipAddress: request.headers.get("x-forwarded-for") || "unknown",
    });

    return NextResponse.json(
      {
        message: "Examen démarré",
        sessionId: session.id,
        duration: exam.duration,
        status: "IN_PROGRESS",
        expiresAt,
      },
      { status: 201 },
    );
  } catch (error) {
    console.error("[EXAM_START_ERROR]", error);
    return NextResponse.json({ error: "Erreur serveur" }, { status: 500 });
  }
}
