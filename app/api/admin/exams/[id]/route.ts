// app/api/admin/exams/[id]/route.ts
// Admin exam update route
import { NextResponse, NextRequest } from "next/server";
import { revalidateTag } from "next/cache";
import { prisma } from "@/lib/prisma";
import { getAdminUser } from "@/lib/auth";
import { createAuditLog } from "@/lib/audit";
import { handleApiError } from "@/lib/error-handler";
import { ExamStatus, ExamType, QuestionType } from "@prisma/client";
import { validateExamStatusTransition } from "@/lib/exams/transitions";
import {
  createScoringSnapshot,
  isPartStructureCompatible,
  readSubmissionScoringSnapshot,
  type ScoringSnapshot,
} from "@/lib/exams/scoring";

interface OptionPayload {
  text: string;
  isCorrect: boolean | string;
  feedback?: string;
}

interface QuestionPayload {
  text: string;
  type: string;
  points: number | string;
  order?: number | string;
  options?: OptionPayload[];
  isRequired?: boolean;
  modelAnswer?: string | null;
  gradingNotes?: string | null;
}

interface ExamPartPayload {
  title: string;
  type: string;
  enabled?: boolean;
  points?: number | string;
  duration?: number | string;
  order?: number | string;
  scenario?: string;
  mode?: string;
  questions?: QuestionPayload[];
}

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const adminUser = await getAdminUser(request);
  if (!adminUser) {
    return NextResponse.json({ error: "Non autorisé" }, { status: 401 });
  }

  const { id } = await params;

  try {
    const exam = await prisma.exam.findUnique({
      where: { id },
      include: {
        formation: true,
        parts: {
          orderBy: { order: "asc" },
          include: {
            questions: {
              orderBy: { order: "asc" },
              include: {
                options: true,
              },
            },
          },
        },
      },
    });

    if (!exam) {
      return NextResponse.json(
        { message: "Examen non trouvé" },
        { status: 404 },
      );
    }

    return NextResponse.json(exam);
  } catch (error) {
    console.error(error);
    return NextResponse.json(
      { message: "Erreur lors de la récupération de l'examen" },
      { status: 500 },
    );
  }
}

interface ComparablePart {
  order: number;
  type: string;
  points: number;
  questions: Array<{ id: string }>;
}

function numericValue(value: number | string | null | undefined, fallback: number): number {
  // Même règle que le `create` ci-dessous (`p.order ? parseInt() : index + 1`).
  if (!value) return fallback;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

/**
 * Structure proposée par le payload d'édition. Les questions n'ont pas d'ID
 * côté client : le `deleteMany`/`create` actuel en génère de nouvelles, donc
 * la comparaison avec une structure figée échoue dès que des questions sont
 * impliquées — c'est précisément ce que la vague 2 (F15) doit empêcher.
 */
function comparablePayloadParts(parts: ExamPartPayload[]): ComparablePart[] {
  return parts.map((part, partIndex) => ({
    order: numericValue(part.order, partIndex + 1),
    type: part.type,
    points: numericValue(part.points, 0),
    questions: (part.questions ?? []).map((_, questionIndex) => ({
      id: `__a_creer_${partIndex}_${questionIndex}__`,
    })),
  }));
}

async function lockedPartsResponse(
  examId: string,
  parts: ExamPartPayload[],
): Promise<NextResponse | null> {
  const submitted = await prisma.examSession.findFirst({
    where: { examId, submittedAt: { not: null } },
    select: { answers: true },
    orderBy: { submittedAt: "asc" },
  });
  if (!submitted) return null;

  // BARÈME FIGÉ : priorité au snapshot enregistré avec la soumission ; à défaut
  // (copies historiques sans `parts`), aux parties actuellement persistées.
  const frozen = readSubmissionScoringSnapshot(submitted.answers);
  let reference: ScoringSnapshot | null = null;
  if (frozen && frozen.parts && frozen.parts.length > 0) {
    reference = frozen;
  } else {
    const persisted = await prisma.examPart.findMany({
      where: { examId },
      orderBy: { order: "asc" },
      select: {
        order: true,
        type: true,
        points: true,
        questions: { select: { id: true }, orderBy: { order: "asc" } },
      },
    });
    reference = createScoringSnapshot(persisted);
  }

  if (isPartStructureCompatible(reference, comparablePayloadParts(parts))) {
    return null;
  }
  return NextResponse.json(
    {
      message: "Les parties d'un examen déjà soumis ne peuvent pas être modifiées.",
      code: "EXAM_PARTS_LOCKED",
    },
    { status: 409 },
  );
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const adminUser = await getAdminUser(request);
  if (!adminUser) {
    return NextResponse.json({ error: "Non autorisé" }, { status: 401 });
  }

  const { id } = await params;

  try {
    const body = await request.json();
    const {
      name,
      title,
      description,
      status,
      scheduledAt,
      opensOn: opensOnInput,
      parts,
      formationId,
      session,
      duration,
      passingScore,
      randomizeQuestions,
      showResults,
      internshipEnabled,
      part1AutoGrade,
      type,
    } = body;

    // #256 m9 — un PATCH sans aucun champ exploitable n'est pas un no-op : il
    // n'a rien à écrire. On le refuse en 400 plutôt que d'ignorer silencieusement
    // la requête. En revanche, un `status` ABSENT du body laisse le statut
    // inchangé (no-op sur la transition) : seul un `status` présent mais vide ou
    // invalide est un 400.
    const PATCHABLE_FIELDS = [
      "status",
      "name",
      "title",
      "description",
      "scheduledAt",
      "opensOn",
      "parts",
      "formationId",
      "session",
      "duration",
      "passingScore",
      "randomizeQuestions",
      "showResults",
      "internshipEnabled",
      "part1AutoGrade",
      "type",
    ] as const;
    if (
      !body ||
      typeof body !== "object" ||
      !PATCHABLE_FIELDS.some((field) => field in body)
    ) {
      return NextResponse.json(
        {
          message: "Corps de requête vide : rien à mettre à jour.",
          code: "EMPTY_EXAM_PATCH",
        },
        { status: 400 },
      );
    }

    // 1. Calculate summary data and prepare atomic update
    const scheduledAtDate = scheduledAt ? new Date(scheduledAt) : null;
    const isValidDate = scheduledAtDate === null || !isNaN(scheduledAtDate.getTime());
    if (!isValidDate) {
      return NextResponse.json(
        {
          message: `Date de démarrage illisible : ${String(scheduledAt)}`,
          code: "INVALID_SCHEDULED_AT",
        },
        { status: 400 },
      );
    }

    // #256 m9 — `opensOn` (journée d'ouverture) est stocké TEL QUE FOURNI ; sa
    // normalisation au minuit de `APP_TIMEZONE` est faite à la lecture, par
    // `lib/exams/time.ts` (règle unique). Une date illisible est un 400.
    const hasOpensOnInput = "opensOn" in body;
    const opensOnDate =
      opensOnInput && opensOnInput !== null && opensOnInput !== undefined
        ? new Date(opensOnInput)
        : null;
    if (opensOnDate && isNaN(opensOnDate.getTime())) {
      return NextResponse.json(
        {
          message: `Journée d'ouverture illisible : ${String(opensOnInput)}`,
          code: "INVALID_OPENS_ON",
        },
        { status: 400 },
      );
    }

    // Matrice des transitions de statut : une transition invalide est refusée en
    // 400 AVANT toute écriture. `status` absent du body = inchangé.
    const current = await prisma.exam.findUnique({
      where: { id },
      select: { id: true, status: true, scheduledAt: true, opensOn: true },
    });
    if (!current) {
      return NextResponse.json(
        { message: "Examen non trouvé" },
        { status: 404 },
      );
    }
    const effectiveScheduledAt = scheduledAt
      ? scheduledAtDate
      : scheduledAt === null
        ? null
        : current.scheduledAt;
    // `undefined` = la base ne connaît pas cette information (champ non lu) :
    // l'exigence d'`opensOn` est alors ignorée plutôt que refusée à tort.
    // `null`, en revanche, est une information connue : aucun jour d'ouverture.
    const effectiveOpensOn = hasOpensOnInput ? opensOnDate : current.opensOn;
    const transition = validateExamStatusTransition({
      from: current.status,
      to: status ?? null,
      scheduledAt: effectiveScheduledAt,
      opensOn: effectiveOpensOn,
    });
    if (!transition.ok) {
      return NextResponse.json(
        { message: transition.message, code: transition.code },
        { status: transition.status },
      );
    }

    // Verrou F15 : une copie déjà soumise fige la structure des parties. On
    // refuse AVANT toute écriture (le `deleteMany`/`create` ci-dessous
    // régénérerait les IDs de questions utilisés dans les réponses).
    if (Array.isArray(parts)) {
      const locked = await lockedPartsResponse(id, parts);
      if (locked) return locked;
    }

    // Calculate totals for summary fields.
    // Plusieurs parties peuvent partager le même type (ex. 4 parties OPEN) :
    // les champs récapitulatifs doivent SOMMER toutes les parties du type,
    // pas prendre la première (sinon 20 pts / 9 questions deviennent 6 / 2).
    const hasParts = Array.isArray(parts);
    const enabledParts = hasParts ? (parts as ExamPartPayload[]).filter((p) => p.enabled) : [];
    const totalPoints = enabledParts.reduce((sum: number, p: ExamPartPayload) => sum + (parseFloat(p.points?.toString() || "0")), 0);
    const pointsFor = (type: string) => Math.round(
      enabledParts
        .filter((p: ExamPartPayload) => p.type === type)
        .reduce((sum: number, p: ExamPartPayload) => sum + (parseFloat(p.points?.toString() || "0")), 0),
    );
    const questionsFor = (type: string) =>
      enabledParts
        .filter((p: ExamPartPayload) => p.type === type)
        .reduce((sum: number, p: ExamPartPayload) => sum + (p.questions?.length || 0), 0);

    // 🏆 ATOMIC UPDATE (Single DB roundtrip for the entire exam structure)
    const exam = await prisma.exam.update({
      where: { id },
      data: {
        name: name || title,
        title: title,
        description,
        // `status` absent du body = inchangé (no-op sur la transition) : ni
        // écriture ni régression de statut.
        status,
        // `scheduledAt` / `opensOn` : PATCH partiel — un champ absent du body
        // ne doit jamais être remis à `null`.
        scheduledAt: "scheduledAt" in body ? scheduledAtDate : undefined,
        opensOn: hasOpensOnInput ? opensOnDate : undefined,
        formation: formationId ? { connect: { id: formationId } } : undefined,
        session,
        duration: (duration !== undefined && duration !== null) ? parseInt(duration.toString()) : undefined,
        // #123 — arrondi serveur (Math.round) et non troncature (parseInt)
        passingScore: (passingScore !== undefined && passingScore !== null) ? Math.round(Number(passingScore)) : undefined,
        // #130 m6 — PATCH partiel : ne pas écraser les booléens absents du body
        randomizeQuestions: randomizeQuestions === undefined ? undefined : randomizeQuestions === true,
        showResults: showResults === undefined ? undefined : showResults === true,
        internshipEnabled: internshipEnabled === undefined ? undefined : internshipEnabled === true,
        part1AutoGrade: part1AutoGrade === undefined ? undefined : part1AutoGrade !== false,
        type: type || undefined,
        // Un PATCH sans `parts` ne doit pas écraser les champs récapitulatifs :
        // ils ne sont recalculés QUE quand un tableau de parties est fourni.
        ...(hasParts ? {
          totalPoints: Math.round(totalPoints),
          part1Enabled: enabledParts.some((p) => p.type === "QCM"),
          part2Enabled: enabledParts.some((p) => p.type === "OPEN"),
          part3Enabled: enabledParts.some((p) => p.type === "CASE_STUDY"),
          part1Questions: questionsFor("QCM"),
          part2Questions: questionsFor("OPEN"),
          part1Points: pointsFor("QCM"),
          part2Points: pointsFor("OPEN"),
          part3Points: pointsFor("CASE_STUDY"),
          part3Mode: (enabledParts.find((p) => p.type === "CASE_STUDY")?.mode as string) || "digital",
          part3Subject: enabledParts.find((p) => p.type === "CASE_STUDY")?.scenario,
        } : {}),

        // 🔄 Replace parts and questions in one go if provided
        ...(hasParts ? {
          parts: {
            deleteMany: {},
            create: parts.map((p: ExamPartPayload, pIdx: number) => ({
              title: p.title,
              type: p.type,
              duration: p.duration ? parseInt(p.duration.toString()) : 30,
              points: p.points ? parseInt(p.points.toString()) : 0,
              order: p.order ? parseInt(p.order.toString()) : pIdx + 1,
              scenario: p.scenario,
              questions: {
                create: (p.questions || []).map((q: QuestionPayload, qIdx: number) => ({
                  text: q.text,
                  type: q.type as QuestionType,
                  points: q.points ? parseFloat(q.points.toString()) : 0,
                  order: q.order ? parseInt(q.order.toString()) : qIdx + 1,
                  isRequired: q.isRequired !== false,
                  modelAnswer: q.modelAnswer?.toString().slice(0, 20000) || null,
                  gradingNotes: q.gradingNotes?.toString().slice(0, 20000) || null,
                  options: (q.options || []).length > 0 ? {
                    create: q.options!.map((o: OptionPayload) => ({
                      text: o.text,
                      isCorrect: o.isCorrect === true || o.isCorrect === "true",
                      feedback: o.feedback || "",
                    }))
                  } : undefined
                }))
              }
            }))
          }
        } : {})
      },
      include: {
        formation: true,
        parts: {
          orderBy: { order: "asc" },
          include: {
            questions: {
              orderBy: { order: "asc" },
              include: {
                options: true,
              },
            },
          },
        },
      },
    });


    // 🛡️ Audit Log (Safety check for null id)
    if (adminUser?.id) {
      await createAuditLog({
        userId: adminUser.id,
        action: 'EXAM_UPDATED',
        resource: 'EXAM',
        resourceId: id,
        newValue: { title: exam?.title, type: exam?.type, status: exam?.status },
        ipAddress: request.headers.get("x-forwarded-for") || "unknown"
      });
    }

    revalidateTag("exams", { expire: 0 });

    return NextResponse.json(exam);
  } catch (error) {
    // #321 — plus de `details: error.message` : les violations de contrainte de
    //        l'update n'atteignent plus le client. Journal serveur,
    //        générique en production, lisible en développement.
    return handleApiError(error, {
      route: "/api/admin/exams/[id]",
      operation: "update_exam",
      userId: adminUser?.id ?? undefined,
    });
  }
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const adminUser = await getAdminUser(request);
  if (!adminUser) {
    return NextResponse.json({ error: "Non autorisé" }, { status: 401 });
  }

  const { id } = await params;

  try {
    await prisma.exam.delete({
      where: { id },
    });

    // 🛡️ Audit Log (Safety check for null id)
    if (adminUser?.id) {
      await createAuditLog({
        userId: adminUser.id,
        action: 'EXAM_DELETED',
        resource: 'EXAM',
        resourceId: id,
        newValue: { deletedAt: new Date().toISOString() },
        ipAddress: request.headers.get("x-forwarded-for") || "unknown"
      });
    }

    revalidateTag("exams", { expire: 0 });

    return NextResponse.json({ message: "Examen supprimé avec succès" });
  } catch (error) {
    // #321 — idem DELETE : l'erreur Prisma de suppression (clé étrangère,
    //        contraintes) reste côté serveur.
    return handleApiError(error, {
      route: "/api/admin/exams/[id]",
      operation: "delete_exam",
      userId: adminUser?.id ?? undefined,
    });
  }
}

