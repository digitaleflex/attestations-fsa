import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getCurrentUser } from '@/lib/auth';
import {
  round2,
  isCorrected,
  resolveExamMax,
  computeFinalScore,
  isPassed,
} from '@/lib/exams/scoring';
import { isGradesVisible } from '@/lib/exams/grades-visibility';
import { resolveDocumentAccess } from '@/lib/documents/access';
import { hasOpened } from '@/lib/exams/time';
import { isExamAvailable } from '@/lib/exams/availability';
import {
  getDashboardSessionStats,
  getCustomBaremeMaxScores,
  getAttestationShowResults,
} from '@/lib/exams/dashboard-queries';
import { maskUserFsaCode } from '@/lib/accounts/fsa-code';
import { privateNoStoreHeaders } from '@/lib/http-cache';

/**
 * #475 — bornes explicites. L'historique et les examens publiés sont lus en
 * page (les plus récents d'abord) ; les compteurs, eux, viennent d'agrégations
 * SQL qui portent sur TOUT l'historique afin que les statistiques restent
 * exactes même au-delà de la page affichée.
 *
 * Contract de réponse : mêmes clés et mêmes types. Seul le nombre d'entrées
 * de `exams.exams` peut être plafonné pour un historique > 100 sessions (les
 * 100 plus récentes sont affichées) ; `statistics.overview` reste calculé sur
 * l'historique complet via SQL.
 */
const DASHBOARD_HISTORY_LIMIT = 100;
const AVAILABLE_EXAMS_LIMIT = 100;

type DisplayStatus =
  | 'COMPLETED'
  | 'SUBMITTED'
  | 'IN_PROGRESS'
  | 'PENDING'
  | 'EXPIRED'
  | 'ARCHIVED'
  | 'AVAILABLE';

/**
 * Mapping d'affichage : on conserve les statuts réels qui empêchent la reprise
 * (PENDING / EXPIRED / ARCHIVED) au lieu de les présenter comme IN_PROGRESS.
 * Règle métier inchangée : seules les sessions IN_PROGRESS sont resumables.
 */
function displayStatus(status: string): DisplayStatus {
  if (isCorrected(status)) return 'COMPLETED';
  if (status === 'PENDING_REVIEW') return 'SUBMITTED';
  if (status === 'PENDING') return 'PENDING';
  if (status === 'EXPIRED') return 'EXPIRED';
  if (status === 'ARCHIVED') return 'ARCHIVED';
  if (status === 'IN_PROGRESS') return 'IN_PROGRESS';
  return status as DisplayStatus;
}

export async function GET(request: Request) {
  try {
    const userSession = await getCurrentUser(request);
    if (!userSession) {
      return NextResponse.json({ error: 'Non autorisé' }, { status: 401, headers: privateNoStoreHeaders() });
    }

    const userId = userSession.id;

    // Lancer toutes les requêtes indépendantes en parallèle (une seule
    // requête d'auth, parallélisation Prisma complète). #475 : une seule
    // lecture de sessions, bornée et sans `answers`, remplace les deux
    // `findMany` historiques ; les compteurs viennent d'une agrégation SQL
    // (une ligne transférée, quelle que soit la taille de l'historique).
    const [
      profile,
      attestations,
      historySessions,
      availableExams,
      notifications,
      unreadNotificationsCount,
      enrollments,
      dashboardStats,
      // 9. Demandes de stage : statuts seuls, bornées, dans le même Promise.all
      // (lecture indépendante — #489 : ne plus attendre le second bloc).
      internshipApplications
    ] = await Promise.all([
      // 1. Profil
      prisma.user.findUnique({
        where: { id: userId },
        select: {
          id: true,
          name: true,
          email: true,
          birthDate: true,
          birthPlace: true,
          phone: true,
          address: true,
          role: true,
          gender: true,
          emailVerified: true,
          // Code FSA personnel : l'équivalent du numéro de candidat.
          fsaCode: true,
          createdAt: true,
          examId: true,
          formationId: true,
          formation: { select: { id: true, name: true } },
          identityStatus: true,
          identityRejectReason: true,
          identitySubmittedAt: true,
          reclamations: {
            where: { type: "CORRECTION", status: 'PENDING' },
            take: 1
          }
        }
      }),
      // 2. Attestations
      prisma.attestation.findMany({
        where: { userId, deletedAt: null },
        include: {
          formation: {
            select: {
              id: true,
              name: true,
              category: true,
            },
          },
        },
        orderBy: { issuedAt: 'desc' }
      }),
      // 3. Historique des sessions — lecture UNIQUE, BORNÉE et SANS `answers`.
      // Champs consommés :
      //   - bloc B (historique affiché) : id, examId, totalScore, finalScore,
      //     status, submittedAt + exam (titre/description/durée/questions/type/
      //     barème/passingScore/showResults) ;
      //   - extractions SQL #475 : les ids servent à lire le seul
      //     `_customBareme.totalMax`, les compteurs sont calculés à part.
      // `answers` (toutes les réponses) n'est VOLONTAIREMENT pas sélectionné :
      // il n'est chargé que par /api/user/results/[id], page de détail.
      prisma.examSession.findMany({
        where: { userId },
        select: {
          id: true,
          examId: true,
          totalScore: true,
          finalScore: true,
          status: true,
          resultsPublishedAt: true,
          submittedAt: true,
          exam: {
            select: {
              title: true,
              name: true,
              description: true,
              totalPoints: true,
              part1Points: true,
              part2Points: true,
              part3Points: true,
              part1Enabled: true,
              part2Enabled: true,
              part3Enabled: true,
              passingScore: true,
              showResults: true,
              duration: true,
              part1Questions: true,
              part2Questions: true,
              type: true,
            },
          },
        },
        orderBy: { submittedAt: 'desc' },
        take: DASHBOARD_HISTORY_LIMIT,
      }),
      // 4. Examens disponibles
      prisma.exam.findMany({
        // Même règle que /api/user/exams : une session annoncée échue peut
        // déjà être ouverte si le cron de bascule n'a pas encore tourné.
        where: { status: { in: ['SCHEDULED', 'PUBLISHED'] } },
        select: {
          id: true,
          title: true,
          name: true,
          description: true,
          totalPoints: true,
          passingScore: true,
          duration: true,
          part1Questions: true,
          part2Questions: true,
          part3Enabled: true,
          type: true,
          status: true,
          scheduledAt: true,
          opensOn: true,
        },
        // #475 : les examens annoncés/publiés sont lus en page, avec une
        // sélection explicite (aucun `include` qui ramènerait questions,
        // parties ou sessions).
        orderBy: [{ scheduledAt: 'desc' }, { id: 'asc' }],
        take: AVAILABLE_EXAMS_LIMIT,
      }),
      // 5. Notifications
      // #475 — la seconde lecture complète des sessions (avec `answers`) a
      // été supprimée : `historySessions` porte déjà `resultsPublishedAt`
      // et les champs nécessaires à la publication par copie.
      // Seules les notifications non lues alimentent la section « importantes ».
      prisma.notification.findMany({
        where: { userId, isRead: false },
        orderBy: { createdAt: 'desc' },
        take: 3,
      }),
      prisma.notification.count({
        where: { userId, isRead: false },
      }),
      // 7. Inscriptions actives : mêmes critères que la page Mes examens.
      prisma.examEnrollment.findMany({
        where: { userId, status: 'ACTIVE' },
        select: { examId: true },
        take: 100,
      }),
      // 8. Compteurs d'aperçu : agrégation SQL, UNE ligne transférée pour tout
      // l'historique (pas de `findMany` supplémentaire, pas de `answers`).
      getDashboardSessionStats(prisma, userId),
      prisma.internshipRequest.findMany({
        where: { userId },
        select: { status: true },
        take: 100,
      }),
    ]);

    if (!profile) {
      return NextResponse.json({ error: 'Utilisateur non trouvé' }, { status: 404, headers: privateNoStoreHeaders() });
    }

    // #475 : le barème figé n'est extrait que pour la page affichée, et sous
    // forme de scalaire — jamais le `answers` complet (réservé à la page de
    // détail autorisée). Les deux extractions SQL sont indépendantes et
    // parallèles : elles ne relisent pas les sessions en entier.
    const [customBaremes, attShowResults] = await Promise.all([
      getCustomBaremeMaxScores(prisma, historySessions.map(s => s.id)),
      getAttestationShowResults(
        prisma,
        userId,
        attestations.map(a => a.formationId).filter(Boolean) as string[],
      ),
    ]);

    // --- FORMATEURS EN MÉMOIRE ---

    // A. Formater les attestations (gestion verrouillage et masquage du code)
    // Règle inchangée : la session OFFICIAL la plus récente de la formation
    // décide du verrouillage ; #475 la calcule via un DISTINCT ON SQL qui ne
    // transfère qu'une ligne par formation (aucune lecture de session).
    const enhancedAttestations = attestations.map((att: any) => {
      const showResults = attShowResults.get(att.formationId);
      const access = resolveDocumentAccess({
        attestation: att,
        session: showResults
          ? {
              id: att.sessionId ?? 'dashboard-formation',
              status: showResults.status,
              exam: { showResults: showResults.showResults, type: 'OFFICIAL' },
            }
          : null,
        identityStatus: profile.identityStatus,
      });
      const isLocked = !access.attestation.unlocked;
      const isPublic = (att.status === 'VALIDATED' || att.status === 'CLAIMED') && !isLocked;
      // Whitelist explicite : une attestation verrouillée ne laisse filtrer
      // aucun champ probant (scores, mentions, sceau, PDF, code réel).
      return {
        id: att.id,
        code: isPublic ? att.code : '••••-••••-••••',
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

    const attStats = {
      total: attestations.length,
      // Une attestation émise mais verrouillée n'est pas encore délivrable.
      validated: enhancedAttestations.filter((a: any) => (a.status === 'VALIDATED' || a.status === 'CLAIMED') && !a.isLocked).length,
      pending: enhancedAttestations.filter((a: any) => a.status === 'PENDING' || ((a.status === 'VALIDATED' || a.status === 'CLAIMED') && a.isLocked)).length,
      rejected: enhancedAttestations.filter((a: any) => a.status === 'REJECTED' || a.status === 'REVOKED').length,
    };

    // B. Formater les examens (disponibles et complétés)
    const now = new Date();
    const submittedExamIds = new Set(historySessions.map(s => s.examId));
    const enrolledExamIds = new Set(enrollments.map((e: { examId: string }) => e.examId));

    const completedExamsFormatted = historySessions.map((sub) => {
      const exam = sub.exam;
      const qCount = exam.part1Questions + exam.part2Questions + (exam.part3Enabled ? 1 : 0);
      // Même sémantique que l'ancien `(answers as any)._customBareme?.totalMax
      // ?? resolveExamMax(exam)`, mais le scalaire vient de l'extraction
      // JSONB ciblée : aucune réponse n'a été transférée pour ce calcul.
      const maxScore = customBaremes.get(sub.id) ?? resolveExamMax(exam);

      const isDone = isCorrected(sub.status);
      const hasFinalScore = typeof sub.finalScore === 'number' && sub.finalScore > 0;
      const finalScore = isDone
        ? hasFinalScore
          ? round2(sub.finalScore)
          : computeFinalScore(sub.totalScore, maxScore)
        : null;
      const passingScore = exam.passingScore ?? 65;
      // Même règle que /api/user/results : délibération en cours = notes masquées.
      const gradesVisible = isGradesVisible(
        sub.status,
        exam.showResults,
        sub.resultsPublishedAt,
      );

      return {
        id: sub.examId,
        submissionId: sub.id,
        examName: exam.title || exam.name,
        examDescription: exam.description,
        status: displayStatus(sub.status),
        score: gradesVisible ? sub.totalScore : null,
        maxScore: maxScore,
        finalScore: gradesVisible ? finalScore : null,
        passingScore,
        passed: gradesVisible
          ? isDone && finalScore !== null && isPassed(finalScore, passingScore)
          : null,
        // Délibération en cours : ni note ni réussite ne sont révélées.
        resultsHidden: !gradesVisible,
        startedAt: sub.submittedAt,
        completedAt: sub.submittedAt,
        duration: `${Math.round(exam.duration / 60)} minutes`,
        questionCount: qCount,
        type: exam.type,
      };
    });

    const availableExamsFormatted = availableExams
      .filter((exam: any) => !submittedExamIds.has(exam.id))
      .filter((exam: any) => !profile.examId || profile.examId === exam.id)
      // Alignement avec /api/user/exams : ouverture calendaire effective et
      // inscription active pour un examen officiel. Aucune règle nouvelle.
      .filter((exam: any) => exam.type === 'MOCK' || enrolledExamIds.has(exam.id))
      .filter((exam: any) => hasOpened(exam, now) && isExamAvailable(exam, now))
      .map((exam: any) => ({
        id: exam.id,
        examName: exam.title || exam.name,
        examDescription: exam.description,
        status: 'AVAILABLE',
        score: 0,
        maxScore: exam.totalPoints || 100,
        finalScore: null,
        passingScore: exam.passingScore ?? 65,
        passed: false,
        startedAt: null,
        completedAt: null,
        duration: `${Math.round(exam.duration / 60)} minutes`,
        questionCount: exam.part1Questions + exam.part2Questions + (exam.part3Enabled ? 1 : 0),
        type: exam.type,
        resultsHidden: false,
      }));

    const examsResult = [...completedExamsFormatted, ...availableExamsFormatted];

    const examsStats = {
      total: examsResult.length,
      completed: examsResult.filter(e => e.status === 'COMPLETED').length,
      inProgress: examsResult.filter(e => e.status === 'IN_PROGRESS').length,
      available: examsResult.filter(e => e.status === 'AVAILABLE').length,
      passed: examsResult.filter(e => e.status === 'COMPLETED' && e.passed === true).length,
    };

    // C. Calculer les statistiques globales
    // Une seule définition du document « délivrable » pour les stats, la
    // progression et les badges : émis, non verrouillé, non supprimé.
    const validAttestations = enhancedAttestations.filter((a: any) =>
      (a.status === 'VALIDATED' || a.status === 'CLAIMED') && !a.isLocked,
    );
    const attestationsCount = validAttestations.length;

    // Seules les sessions corrigées comptent comme réussies/échouées.
    // Un examen `showResults=false` ne révèle ni note ni réussite : ses
    // sessions sont exclues des statistiques affichées au candidat.
    // #475 : ces compteurs sont calculés PAR LA BASE (une ligne transférée),
    // sur TOUT l'historique — l'historique affiché est borné à 100 sessions.
    // La règle SQL inclut désormais la publication par copie
    // (`resultsPublishedAt`), conformément à `isGradesVisible`.
    const {
      totalExams: examsCompletedCount,
      examsPassed: examsPassedCount,
      totalMockExams: mockExamsCompletedCount,
      mockExamsPassed: mockExamsPassedCount,
      averageScore,
    } = dashboardStats;

    const internshipsApplied = internshipApplications.length;
    const internshipsAccepted = internshipApplications.filter(i => i.status === 'ACCEPTED').length;

    // Progression mensuelle
    const monthlyProgression = [];
    for (let i = 5; i >= 0; i--) {
      const monthDate = new Date();
      monthDate.setMonth(now.getMonth() - i);
      const m = monthDate.getMonth();
      const y = monthDate.getFullYear();

      const count = validAttestations.filter(a => {
        const d = new Date(a.issuedAt);
        return d.getMonth() === m && d.getFullYear() === y;
      }).length;

      monthlyProgression.push({
        month: monthDate.toLocaleDateString('fr-FR', { month: 'short', year: 'numeric' }),
        attestations: count,
      });
    }

    const badges = [];
    if (attestationsCount >= 1) badges.push({ id: 'first_cert', name: 'Premier Certificat', icon: '🎓' });
    if (attestationsCount >= 5) badges.push({ id: 'five_certs', name: '5 Certificats', icon: '🏆' });
    if (examsPassedCount >= 1) badges.push({ id: 'first_exam', name: 'Premier Examen Réussi', icon: '✅' });
    if (mockExamsPassedCount >= 1) badges.push({ id: 'first_mock', name: 'Entraînement Actif', icon: '🧠' });
    if (averageScore >= 90) badges.push({ id: 'excellence', name: 'Excellence', icon: '⭐' });

    // Le code FSA personnel ne quitte jamais le serveur : seul son masque et
    // sa présence sont exposés. La révélation passe par /api/user/fsa-code/reveal.
    const { fsaCode, ...safeProfile } = profile;

    return NextResponse.json(
      {
      profile: {
        ...safeProfile,
        hasFsaCode: Boolean(fsaCode),
        fsaCodeMasked: maskUserFsaCode(fsaCode),
      },
      attestations: {
        // Liste courte pour l'affichage ; les statistiques portent sur toutes
        // les attestations (plus de `take: 5` qui les tronquait).
        attestations: enhancedAttestations.slice(0, 5),
        stats: attStats
      },
      exams: {
        exams: examsResult,
        stats: examsStats
      },
      notifications: {
        notifications,
        unreadCount: unreadNotificationsCount
      },
      statistics: {
        overview: {
          memberSince: profile.createdAt,
          totalAttestations: attestationsCount,
          totalExams: examsCompletedCount,
          examsPassed: examsPassedCount,
          totalMockExams: mockExamsCompletedCount,
          mockExamsPassed: mockExamsPassedCount,
          averageScore,
          totalInternships: internshipsApplied,
          internshipsAccepted,
        },
        monthlyProgression,
        badges,
      },
      },
      { headers: privateNoStoreHeaders() },
    );

  } catch (error: unknown) {
    console.error('Erreur API dashboard-data:', error);
    return NextResponse.json({ error: 'Erreur serveur' }, { status: 500, headers: privateNoStoreHeaders() });
  }
}
