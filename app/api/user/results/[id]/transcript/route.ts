import { NextResponse, type NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import {
  computeFinalScore,
  isPassed,
  readPartScores,
  resolveExamMax,
  round2,
} from "@/lib/exams/scoring";
import { documentLockMessage } from "@/lib/documents/unlock";
import { resolveDocumentAccess } from "@/lib/documents/access";
import { buildTranscriptPdf } from "@/lib/documents/transcript-pdf";
import { createAuditLog } from "@/lib/audit";

/**
 * GET /api/user/results/[id]/transcript — relevé de notes PDF.
 *
 * Double garde : (1) le relevé n'est produit que pour la session du candidat
 * authentifié ; (2) identité vérifiée + résultats publiés sont exigés avant
 * toute génération, exactement comme pour l'attestation.
 */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const user = await getCurrentUser(request);
    if (!user) {
      return NextResponse.json({ error: "Non autorisé" }, { status: 401 });
    }
    const { id } = await params;

    const [session, owner, attestation] = await Promise.all([
      prisma.examSession.findUnique({
        where: { id },
        include: {
          exam: {
            select: {
              id: true,
              title: true,
              type: true,
              showResults: true,
              part1Points: true,
              part2Points: true,
              part3Points: true,
              totalPoints: true,
              passingScore: true,
              parts: {
                select: { id: true, order: true, title: true, points: true },
                orderBy: { order: "asc" },
              },
            },
          },
        },
      }),
      prisma.user.findUnique({
        where: { id: user.id },
        select: { name: true, identityStatus: true },
      }),
      prisma.attestation.findFirst({
        where: { sessionId: id },
        select: { id: true, sessionId: true, status: true },
      }),
    ]);

    if (!session) {
      return NextResponse.json({ error: "Résultat non trouvé" }, { status: 404 });
    }
    if (session.userId !== user.id) {
      return NextResponse.json({ error: "Accès refusé" }, { status: 403 });
    }

    const exam = session.exam;
    const access = resolveDocumentAccess({
      attestation,
      session: session as never,
      identityStatus: owner?.identityStatus,
    });

    if (!access.transcript.unlocked) {
      return NextResponse.json(
        {
          error: documentLockMessage(access.transcript.reason),
          code: access.transcript.reason,
        },
        { status: 403 },
      );
    }

    const answers = session.answers as { _customBareme?: { totalMax?: number } } | null;
    const maxScore = answers?._customBareme?.totalMax ?? resolveExamMax(exam ?? {});
    const scores = readPartScores(session.answers);
    const passingScore = exam?.passingScore ?? 65;
    const finalScore =
      typeof session.finalScore === "number" && Number.isFinite(session.finalScore)
        ? round2(session.finalScore)
        : computeFinalScore(session.totalScore, maxScore);

    try {
      await createAuditLog({
        userId: user.id,
        action: "TRANSCRIPT_DOWNLOADED",
        resource: "EXAM",
        resourceId: session.id,
        newValue: { finalScore, sessionStatus: session.status },
        ipAddress: request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? null,
      });
    } catch (error) {
      console.error("[TRANSCRIPT_AUDIT_PENDING]", session.id, error);
    }

    const bytes = buildTranscriptPdf({
      candidateName: owner?.name ?? "",
      examTitle: exam?.title ?? "Examen",
      examType: exam?.type ?? "OFFICIAL",
      submittedAt: session.submittedAt,
      gradedAt: session.gradedAt,
      parts: (exam?.parts ?? []).map((part) => ({
        order: part.order ?? 0,
        title: part.title ?? "",
        points: part.points ?? 0,
        score: scores?.[String(part.order)] ?? null,
      })),
      totalScore: session.totalScore,
      maxScore,
      finalScore,
      passingScore,
      passed: isPassed(finalScore, passingScore),
    });

    return new NextResponse(Buffer.from(bytes), {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="releve-${session.id}.pdf"`,
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    console.error("[TRANSCRIPT_PDF_ERROR]", error);
    return NextResponse.json({ error: "Erreur serveur" }, { status: 500 });
  }
}
