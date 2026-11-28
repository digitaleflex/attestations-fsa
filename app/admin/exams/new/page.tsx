"use client";

import { ExamForm } from "@/components/exams/exam-form";
import { PageHeader } from "@/components/admin/PageHeader";

export default function CreateExamPage() {
  return (
    <div className="p-4 md:p-8 max-w-7xl mx-auto space-y-6">
      <PageHeader
        title="Créer un nouvel examen"
        description="Concevez une épreuve académique structurée et performante."
        breadcrumb={[
          { label: "Examens", href: "/admin/exams" },
          { label: "Nouvel examen" },
        ]}
      />

      <ExamForm />
    </div>
);
}
