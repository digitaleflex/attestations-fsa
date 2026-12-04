import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { isAdminAuthenticated, getAdminUser } from '@/lib/auth';

// GET /api/admin/submissions/[id] - Récupérer une soumission spécifique
export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const adminUser = await getAdminUser(request);
    if (!adminUser) {
      return NextResponse.json({ error: 'Non autorisé - Admin requis' }, { status: 401 });
    }

    const { id } = await params;

    const submission = await prisma.examSession.findUnique({
      where: { id },
      include: {
        candidate: {
          select: {
            id: true,
            name: true,
            email: true,
            phone: true,
          }
        },
        exam: {
          include: {
            // Ordre d'épreuve : le correcteur lit A, B, C, D puis les questions
            // dans l'ordre, sans dépendre de l'ordre d'insertion en base.
            parts: {
              orderBy: { order: 'asc' },
              include: {
                questions: {
                  orderBy: { order: 'asc' },
                  include: {
                    options: { orderBy: { id: 'asc' } }
                  }
                }
              }
            }
          }
        }
      }
    });

    if (!submission) {
      return NextResponse.json({ error: 'Soumission non trouvée' }, { status: 404 });
    }

    // Projection explicite : le correcteur reçoit l'identité minimale, les
    // notes, les réponses et la structure ordonnée de l'épreuve. Les champs
    // internes (userId, archivage, expiration, configuration privée) et les
    // corrigés type ne sortent pas d'ici vers une autre surface : les routes
    // candidat utilisent un `select` qui les exclut.
    const exam = submission.exam;
    const formattedSubmission = {
      id: submission.id,
      status: submission.status,
      type: submission.type,
      scorePart1: submission.scorePart1,
      scorePart2: submission.scorePart2,
      scorePart3: submission.scorePart3,
      score: submission.score,
      totalScore: submission.totalScore,
      finalScore: submission.finalScore,
      internshipScore: submission.internshipScore,
      startedAt: submission.startedAt,
      submittedAt: submission.submittedAt,
      gradedAt: submission.gradedAt,
      gradedBy: submission.gradedBy,
      answers: submission.answers,
      observations: submission.observations,
      qcmScore: submission.scorePart1 || 0,
      // Les corrigés type / consignes de notation ne sont renvoyés qu'ici,
      // après authentification admin (les routes candidat les excluent).
      canViewGradingKeys: true,
      candidate: submission.candidate,
      exam: {
        id: exam.id,
        name: exam.name,
        title: exam.title,
        type: exam.type,
        passingScore: exam.passingScore,
        showResults: exam.showResults,
        internshipEnabled: exam.internshipEnabled,
        part1AutoGrade: exam.part1AutoGrade,
        totalPoints: exam.totalPoints,
        part1Enabled: exam.part1Enabled,
        part2Enabled: exam.part2Enabled,
        part3Enabled: exam.part3Enabled,
        part1Points: exam.part1Points,
        part2Points: exam.part2Points,
        part3Points: exam.part3Points,
        parts: exam.parts,
      },
    };

    return NextResponse.json(formattedSubmission);

  } catch (error: any) {
    console.error('Erreur soumission admin:', error);
    return NextResponse.json({ 
      error: 'Erreur lors de la récupération de la soumission' 
    }, { status: 500 });
  }
}
