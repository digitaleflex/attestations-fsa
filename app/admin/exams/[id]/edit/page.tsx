"use client";

import { useEffect, useState } from "react";
import { ExamForm } from "@/components/exams/exam-form";
import { Loader2 } from "lucide-react";
import { PageHeader } from "@/components/admin/PageHeader";
import Link from "next/link";
import { useParams } from "next/navigation";
import type { ExamFormData, Part, Question } from "@/components/exams/types";
import { appDayKey, toAppWallClock } from "@/lib/exams/schedule-ui";

type ApiOption = { text: string; isCorrect: boolean; feedback?: string | null };
type ApiQuestion = {
  text: string;
  type: Question["type"];
  points: number;
  order: number;
  options?: ApiOption[];
  modelAnswer?: string | null;
  gradingNotes?: string | null;
};
type ApiPart = {
  id?: string;
  title: string;
  type: Part["type"];
  duration?: number | null;
  points: number;
  order: number;
  scenario?: string | null;
  subject?: string | null;
  mode?: Part["mode"];
  questions?: ApiQuestion[];
};
type EditInitialData = Partial<ExamFormData> & { id?: string } & Record<string, unknown>;

type ApiExam = Partial<ExamFormData> & {
  id?: string;
  scheduledAt?: string | null;
  opensOn?: string | null;
  parts?: ApiPart[];
  part3Mode?: Part["mode"];
  [key: string]: unknown;
};

export default function EditExamPage() {
  const params = useParams();
  const [exam, setExam] = useState<EditInitialData | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetch(`/api/admin/exams/${params?.id}`)
      .then((res) => res.json())
      .then((data: ApiExam) => {
        if (data.id) {
          // Transform API response to form data format (preserve every editable field)
          const scheduledAt = (() => {
            if (!data.scheduledAt) return "";
            return toAppWallClock(data.scheduledAt) ?? "";
          })();

          // `opensOn` est stocké en UTC (minuit Porto-Novo = 23:00 UTC la
          // veille) mais se saisit comme un JOUR : on le relit en clé de
          // journée Africa/Porto-Novo, sinon l'édition affiche la veille et
          // décale l'ouverture d'un jour à chaque sauvegarde.
          const opensOn = (() => {
            const explicit = appDayKey(data.opensOn);
            if (explicit) return explicit;
            return data.scheduledAt ? appDayKey(data.scheduledAt) ?? "" : "";
          })();

          const formData: EditInitialData = {
            id: data.id,
            title: data.title || data.name || "",
            description: data.description || "",
            status: data.status || "DRAFT",
            scheduledAt,
            opensOn,
            session: data.session || "",
            duration: data.duration ?? 3600,
            passingScore: data.passingScore ?? 65,
            type: data.type || "OFFICIAL",
            randomizeQuestions: data.randomizeQuestions ?? false,
            showResults: data.showResults ?? false,
            requireIdentityVerification: data.requireIdentityVerification ?? true,
            part1AutoGrade: data.part1AutoGrade ?? true,
            formationId: data.formationId || "",
            part1Enabled: data.part1Enabled ?? false,
            part1Points: data.part1Points ?? 0,
            part1Questions: data.part1Questions ?? 0,
            part2Enabled: data.part2Enabled ?? false,
            part2Points: data.part2Points ?? 0,
            part2Questions: data.part2Questions ?? 0,
            part3Enabled: data.part3Enabled ?? false,
            part3Mode: data.part3Mode || "digital",
            part3Points: data.part3Points ?? 0,
            part3Subject: data.part3Subject || "",
            parts:
              data.parts?.map((p: ApiPart) => ({
                id: p.id,
                title: p.title,
                type: p.type,
                duration: p.duration || 30,
                points: p.points,
                order: p.order,
                enabled: true,
                scenario: p.scenario || p.subject || undefined,
                // ExamPart has no `mode` column: the case-study mode lives on Exam.part3Mode
                mode:
                  p.type === "CASE_STUDY"
                    ? data.part3Mode || "digital"
                    : p.mode || "digital",
                questions:
                  p.questions?.map((q: ApiQuestion) => ({
                    text: q.text,
                    type: q.type,
                    points: q.points,
                    order: q.order,
                    modelAnswer: q.modelAnswer ?? "",
                    gradingNotes: q.gradingNotes ?? "",
                    options: q.options?.map((o: ApiOption) => ({
                      text: o.text,
                      isCorrect: o.isCorrect,
                      feedback: o.feedback || "",
                    })),
                  })) || [],
              })) || [],
          };
          setExam(formData);
        }
        setLoading(false);
      })
      .catch(() => setLoading(false));
  }, [params?.id]);

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] gap-4">
        <Loader2 className="w-10 h-10 animate-spin text-primary" />
        <p className="text-slate-500 dark:text-slate-400 font-medium">Chargement de l&apos;examen...</p>
      </div>
    );
  }

  if (!exam) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] gap-4">
        <p className="text-rose-500 font-bold">Examen non trouvé</p>
        <Link href="/admin/exams" className="text-primary hover:underline">
          Retour aux examens
        </Link>
      </div>
    );
  }

  return (
    <div className="p-4 md:p-8 max-w-7xl mx-auto space-y-6">
      <PageHeader
        title="Modification de l'examen"
        description="Optimisez ou mettez à jour votre examen."
        breadcrumb={[
          { label: "Examens", href: "/admin/exams" },
          { label: "Modifier" },
        ]}
      />

      <ExamForm initialData={exam} />
    </div>
);
}
