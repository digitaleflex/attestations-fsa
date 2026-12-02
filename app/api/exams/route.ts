import { NextResponse, NextRequest } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getAdminUser, getCurrentUser } from '@/lib/auth';
import { createAuditLog } from '@/lib/audit';
import { z } from 'zod';

const ExamSchema = z.object({
  title: z.string().min(1),
  description: z.string().optional(),
  status: z.enum(['DRAFT', 'PUBLISHED', 'SCHEDULED', 'ARCHIVED']).default('DRAFT'),
  type: z.enum(['OFFICIAL', 'MOCK']).default('OFFICIAL'),
  scheduledAt: z.string().optional().nullable(),
  internshipEnabled: z.boolean().optional().default(false),
  part1AutoGrade: z.boolean().optional().default(true),
  parts: z.array(z.object({
    title: z.string(),
    type: z.string(),
    duration: z.number(),
    points: z.number(),
    order: z.number(),
    scenario: z.string().optional(),
    questions: z.array(z.object({
      text: z.string(),
      type: z.enum(['SINGLE_CHOICE', 'MULTIPLE_CHOICE', 'OPEN']),
      points: z.number(),
      order: z.number(),
      isRequired: z.boolean().optional(),
      modelAnswer: z.string().max(20000).optional().nullable(),
      gradingNotes: z.string().max(20000).optional().nullable(),
      options: z.array(z.object({
        text: z.string(),
        isCorrect: z.boolean()
      })).optional()
    })).optional()
  })).min(3).max(3)
});

export async function GET(request: NextRequest) {
  const adminUser = await getAdminUser(request);
  if (!adminUser) {
    return NextResponse.json({ error: 'Non autorisé' }, { status: 401 });
  }

  try {
    const exams = await prisma.exam.findMany({
      include: {
        _count: {
          select: { sessions: true }
        }
      },
      orderBy: { createdAt: 'desc' }
    });
    return NextResponse.json(exams);
  } catch (error) {
    console.error(error);
    return NextResponse.json({ message: "Erreur lors de la récupération des examens" }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  const adminUser = await getAdminUser(request);
  if (!adminUser) {
    return NextResponse.json({ error: 'Non autorisé' }, { status: 401 });
  }

  const currentUser = await getCurrentUser(request);

  try {
    const body = await request.json();
    const parse = ExamSchema.safeParse(body);

    if (!parse.success) {
      return NextResponse.json({ message: 'Entrée invalide', details: parse.error.issues }, { status: 400 });
    }

    const { title, description, status, type, scheduledAt, parts, internshipEnabled, part1AutoGrade } = parse.data;

    const exam = await prisma.exam.create({
      data: {
        title,
        name: title, // title and name are both in schema
        description,
        status,
        type,
        scheduledAt: scheduledAt ? new Date(scheduledAt) : null,
        // #130 m5 — champs legacy calculés depuis les parts réelles (pas 20/40/40)
        part1Enabled: parts.some((p) => p.type === "QCM"),
        part2Enabled: parts.some((p) => p.type === "OPEN"),
        part3Enabled: parts.some((p) => p.type === "CASE_STUDY"),
        part1Points: Math.round(parts.filter((p) => p.type === "QCM").reduce((n, p) => n + (p.points || 0), 0)),
        part2Points: Math.round(parts.filter((p) => p.type === "OPEN").reduce((n, p) => n + (p.points || 0), 0)),
        part3Points: Math.round(parts.filter((p) => p.type === "CASE_STUDY").reduce((n, p) => n + (p.points || 0), 0)),
        totalPoints: Math.round(parts.reduce((n, p) => n + (p.points || 0), 0)),
        internshipEnabled: internshipEnabled ?? false,
        part1AutoGrade: part1AutoGrade !== false,
        parts: {
          create: parts.map((part) => ({
            title: part.title,
            type: part.type,
            duration: part.duration,
            points: part.points,
            order: part.order,
            scenario: part.scenario,
            questions: {
              create: part.questions?.map((q) => ({
                text: q.text,
                type: q.type,
                points: q.points,
                order: q.order,
                isRequired: q.isRequired !== false,
                modelAnswer: q.modelAnswer?.slice(0, 20000) || null,
                gradingNotes: q.gradingNotes?.slice(0, 20000) || null,
                options: {
                  create: q.options?.map((o) => ({
                    text: o.text,
                    isCorrect: o.isCorrect
                  }))
                }
              }))
            }
          }))
        }
      },
      include: {
        parts: {
          include: {
            questions: {
              include: {
                options: true
              }
            }
          }
        }
      }
    });

    // 🛡️ Audit Log
    await createAuditLog({
      userId: currentUser?.id || "",
      action: 'EXAM_CREATED',
      resource: 'EXAM',
      resourceId: exam.id,
      newValue: { title: exam.title, type: exam.type, status: exam.status },
      ipAddress: request.headers.get("x-forwarded-for") || "unknown"
    });

    return NextResponse.json(exam, { status: 201 });
  } catch (error) {
    console.error(error);
    return NextResponse.json({ message: "Erreur lors de la création de l'examen" }, { status: 500 });
  }
}
