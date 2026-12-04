import { NextResponse } from 'next/server';
import { getAdminUser, getCurrentUser } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { applyRateLimitByUser } from '@/lib/rate-limit';
import { hasOpened, lockedPayload } from '@/lib/exams/time';
import { canDraft } from '@/lib/exams/session-status';
import {
  checkExamEligibility,
  enrollmentForbiddenResponse,
} from '@/lib/exams/eligibility';
import { expectedAnswerKeys, type CompletenessPart } from '@/lib/exams/completeness';
import {
  saveDraft,
  loadDraft,
  loadDraftWithStatus,
  deleteDraft,
  isValidExamDraft,
  type ExamDraft,
} from '@/lib/exam-draft';

/**
 * #256 — la synchronisation du brouillon était le point d'entrée le plus
 * sollicité du flux examen (toutes les 15 s côté client) et le seul sans
 * limite. La limite `examDraft` est calée au-dessus du rythme nominal afin de
 * ne jamais pénaliser un examen légitime, tout en bloquant une boucle.
 * Appliquée APRÈS l'authentification (clé par utilisateur) et AVANT tout
 * accès à l'examen : un candidat non inscrit ne consomme aucun quota.
 */
async function ensureDraftRateLimit(request: Request, userId: string) {
  const rateLimit = await applyRateLimitByUser(request, userId, 'examDraft');
  return rateLimit.allowed ? null : rateLimit.response;
}

type ExamWithParts = {
  id: string;
  type: 'OFFICIAL' | 'MOCK';
  status: string;
  scheduledAt: Date | null;
  opensOn: Date | null;
  parts?: CompletenessPart[];
};

/**
 * Contrôle d'accès commun aux trois verbes du brouillon.
 * Ordre des contrôles : existence (404) → ouverture jour J (423) → éligibilité
 * inscription (403). Le verrou est donc évalué AVANT l'éligibilité : un
 * candidat non inscrit sur un examen verrouillé n'apprend rien de plus qu'un
 * candidat inscrit.
 *
 * Renvoie l'examen (avec le catalogue des questions autorisées) en cas de
 * succès, une Response en cas de refus.
 */
async function ensureEligible(
  request: Request,
  examId: string,
  userId: string,
): Promise<{ exam: ExamWithParts } | Response> {
  const [adminUser, exam] = await Promise.all([
    getAdminUser(request),
    prisma.exam.findUnique({
      where: { id: examId },
      select: {
        id: true,
        type: true,
        status: true,
        scheduledAt: true,
        opensOn: true,
        // Catalogue des clés de réponse légitimes : une réponse ne peut pas
        // être rattachée à une question d'un autre examen.
        parts: {
          select: {
            id: true,
            type: true,
            questions: { select: { id: true } },
          },
        },
      },
    }),
  ]);

  if (!exam) {
    return Response.json({ error: 'Examen non trouvé' }, { status: 404 });
  }

  const now = new Date();
  if (!hasOpened(exam, now)) {
    return NextResponse.json(lockedPayload(exam, now), { status: 423 });
  }

  const eligibility = await checkExamEligibility({
    userId,
    examId: exam.id,
    examType: exam.type,
    isAdmin: adminUser !== null,
  });
  if (!eligibility.eligible) return enrollmentForbiddenResponse(eligibility);

  return { exam: exam as ExamWithParts };
}

/**
 * Garde de statut de la session (vague 2 — F17). Une session soumise, expirée
 * ou archivée ne peut plus avoir de brouillon lu/écrit. En revanche, l'absence
 * de session reste autorisée : le POST peut créer un brouillon avant /start.
 */
async function ensureDraftSession(examId: string, userId: string) {
  const session = await prisma.examSession.findFirst({
    where: { examId, userId },
    select: { status: true },
  });
  if (session && !canDraft(session.status)) {
    return NextResponse.json(
      {
        error: "Brouillon indisponible : la session d'examen n'est plus en cours.",
        code: "EXAM_SESSION_LOCKED",
        status: session.status,
      },
      { status: 409 },
    );
  }
  return null;
}

function invalidDraft(message = 'Brouillon invalide ou trop volumineux') {
  return NextResponse.json({ error: message, code: 'DRAFT_INVALID' }, { status: 400 });
}

/** Normalise le résultat de `saveDraft` (anciens mocks/ancienne signature comprise). */
function normalizeSaveOutcome(
  outcome: boolean | { saved: boolean; stale?: boolean; draft?: ExamDraft | null },
) {
  if (typeof outcome === 'boolean') {
    return { saved: outcome, stale: false, draft: null as ExamDraft | null };
  }
  return {
    saved: outcome.saved === true,
    stale: outcome.stale === true,
    draft: outcome.draft ?? null,
  };
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getCurrentUser(request);
    if (!user) {
      return NextResponse.json({ error: 'Non autorisé' }, { status: 401 });
    }

    const limited = await ensureDraftRateLimit(request, user.id);
    if (limited) return limited;

    const { id: examId } = await params;
    const access = await ensureEligible(request, examId, user.id);
    if (access instanceof Response) return access;

    const sessionLock = await ensureDraftSession(examId, user.id);
    if (sessionLock) return sessionLock;

    const declaredLength = Number(request.headers?.get?.('content-length') ?? 0);
    if (declaredLength > 512_000) {
      return NextResponse.json(
        { error: 'Brouillon trop volumineux', code: 'DRAFT_INVALID' },
        { status: 413 },
      );
    }

    let body: Record<string, unknown>;
    try {
      body = (await request.json()) as Record<string, unknown>;
    } catch {
      return invalidDraft('Brouillon JSON invalide');
    }
    if (body === null || typeof body !== 'object' || Array.isArray(body)) {
      return invalidDraft();
    }

    const { answers, timeRemaining, currentPart, revision, lastSync, updatedAt } = body;
    if (answers === null || typeof answers !== 'object' || Array.isArray(answers)) {
      return invalidDraft('Réponses manquantes ou invalides');
    }
    if (
      (timeRemaining !== undefined && typeof timeRemaining !== 'number') ||
      (currentPart !== undefined && typeof currentPart !== 'number') ||
      (revision !== undefined &&
        (!Number.isSafeInteger(revision) ||
          (revision as number) < 0 ||
          // Une révision farfelue empoisonnerait la clé : plus aucune écriture
          // légitime ne pourrait la dépasser. Tolérance de 5 min d'horloge.
          (revision as number) > Date.now() + 300_000)) ||
      (lastSync !== undefined &&
        (typeof lastSync !== 'string' || Number.isNaN(Date.parse(lastSync)))) ||
      (updatedAt !== undefined &&
        (typeof updatedAt !== 'string' || Number.isNaN(Date.parse(updatedAt))))
    ) {
      return invalidDraft();
    }

    // `Object.fromEntries` crée un objet sans prototype pollué : une clé
    // "__proto__" reçue devient une simple propriété, jamais un prototype.
    const safeAnswers = Object.fromEntries(Object.entries(answers));

    // Les clés doivent appartenir à l'examen. Les mocks de tests historiques
    // ne fournissent pas le catalogue `parts` : dans ce cas la vérification
    // est ignorée (en production le `select` ci-dessus le fournit toujours).
    if (access.exam.parts && access.exam.parts.length > 0) {
      const allowed = expectedAnswerKeys(access.exam.parts as CompletenessPart[]);
      if (Object.keys(safeAnswers).some((key) => !allowed.has(key))) {
        return invalidDraft('Une réponse ne correspond pas à une question de cet examen');
      }
    }

    const editTime =
      typeof updatedAt === 'string' ? updatedAt : typeof lastSync === 'string' ? lastSync : null;
    const draft: ExamDraft = {
      answers: safeAnswers as Record<string, string>,
      timeRemaining: (timeRemaining as number | undefined) ?? 0,
      currentPart: (currentPart as number | undefined) ?? 1,
      lastSync: editTime ?? new Date().toISOString(),
      ...(revision === undefined ? {} : { revision: revision as number }),
      ...(editTime ? { updatedAt: editTime } : {}),
    };
    if (!isValidExamDraft(draft)) return invalidDraft();

    const outcome = normalizeSaveOutcome(await saveDraft(examId, user.id, draft));
    if (!outcome.saved) {
      if (outcome.stale) {
        return NextResponse.json(
          {
            error: 'Une version plus récente du brouillon existe déjà',
            code: 'DRAFT_STALE',
            draft: outcome.draft,
          },
          { status: 409 },
        );
      }
      // Stockage indisponible ou écriture refusée : le client doit rester en
      // état « erreur/hors ligne », jamais afficher « sauvegardé ».
      return NextResponse.json(
        {
          error: 'Brouillon non sauvegardé',
          code: 'DRAFT_STORAGE_UNAVAILABLE',
          // Contrat conservé pour les clients qui lisent `saved` (#482).
          saved: false,
        },
        { status: 503 },
      );
    }

    return NextResponse.json({ saved: true, revision: draft.revision ?? 0 });
  } catch (error) {
    console.error('[DRAFT SAVE ERROR]', error);
    return NextResponse.json({ error: 'Erreur serveur' }, { status: 500 });
  }
}

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getCurrentUser(request);
    if (!user) {
      return NextResponse.json({ error: 'Non autorisé' }, { status: 401 });
    }

    const limited = await ensureDraftRateLimit(request, user.id);
    if (limited) return limited;

    const { id: examId } = await params;
    const access = await ensureEligible(request, examId, user.id);
    if (access instanceof Response) return access;

    const sessionLock = await ensureDraftSession(examId, user.id);
    if (sessionLock) return sessionLock;

    // Clé = (examen, utilisateur) : aucun brouillon d'un autre candidat ne
    // peut être renvoyé, même avec un examen identique.
    // `loadDraftWithStatus` distingue « vide » et « indisponible ». Le repli
    // sur `loadDraft` couvre les intégrations qui n'exposent que l'API
    // historique, sans jamais perdre la copie du candidat.
    let draft: ExamDraft | null;
    let available: boolean;
    try {
      const outcome = await loadDraftWithStatus(examId, user.id);
      draft = outcome?.draft ?? null;
      available = outcome?.available ?? true;
    } catch (error) {
      console.warn("[DRAFT_STATUS_FALLBACK]", error);
      draft = (await loadDraft(examId, user.id)) ?? null;
      available = true;
    }
    if (!available) {
      // Ne jamais confondre « Redis indisponible » avec « aucun brouillon » :
      // le client doit garder sa copie locale au lieu de la remplacer par vide.
      return NextResponse.json(
        {
          draft: null,
          available: false,
          error: 'Stockage du brouillon indisponible',
          code: 'DRAFT_STORAGE_UNAVAILABLE',
        },
        { status: 503 },
      );
    }
    return NextResponse.json({ draft, available: true });
  } catch (error) {
    console.error('[DRAFT LOAD ERROR]', error);
    return NextResponse.json({ error: 'Erreur serveur' }, { status: 500 });
  }
}

export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getCurrentUser(request);
    if (!user) {
      return NextResponse.json({ error: 'Non autorisé' }, { status: 401 });
    }

    const limited = await ensureDraftRateLimit(request, user.id);
    if (limited) return limited;

    const { id: examId } = await params;
    const access = await ensureEligible(request, examId, user.id);
    if (access instanceof Response) return access;

    const sessionLock = await ensureDraftSession(examId, user.id);
    if (sessionLock) return sessionLock;

    const deleted = await deleteDraft(examId, user.id);

    return NextResponse.json({ deleted });
  } catch (error) {
    console.error('[DRAFT DELETE ERROR]', error);
    return NextResponse.json({ error: 'Erreur serveur' }, { status: 500 });
  }
}
