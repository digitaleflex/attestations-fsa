/**
 * Relevé de notes PDF serveur (nouveau document probant dérivé).
 *
 * Le PDF n'est JAMAIS généré côté navigateur : cette fonction tourne côté
 * serveur, juste avant la réponse HTTP, et aucun fichier n'est persisté
 * (le relevé est recalculé à partir de la session corrigée, ce qui évite
 * toute divergence avec la note publiée). L'accès est vérifié par la route
 * AVANT tout appel ici (`lib/documents/unlock.ts`).
 */
import { jsPDF } from "jspdf";

export interface TranscriptPartRow {
  title: string;
  order: number;
  points: number;
  score: number | null;
}

export interface TranscriptPdfInput {
  candidateName: string;
  examTitle: string;
  examType: string;
  submittedAt: Date | string | null;
  gradedAt: Date | string | null;
  parts: TranscriptPartRow[];
  totalScore: number | null;
  maxScore: number;
  finalScore: number | null;
  passingScore: number;
  passed: boolean;
}

function formatDate(value: Date | string | null): string {
  if (!value) return "—";
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime())
    ? "—"
    : new Intl.DateTimeFormat("fr-FR", {
        dateStyle: "long",
        timeZone: "Africa/Porto-Novo",
      }).format(date);
}

function number(value: number | null): string {
  return typeof value === "number" && Number.isFinite(value) ? String(value) : "—";
}

/** Construit le PDF et renvoie ses octets (prêts pour `Response.body`). */
export function buildTranscriptPdf(input: TranscriptPdfInput): Uint8Array {
  const doc = new jsPDF({ unit: "mm", format: "a4" });
  const pageWidth = doc.internal.pageSize.getWidth();
  let y = 20;

  doc.setFont("helvetica", "bold");
  doc.setFontSize(16);
  doc.text("Ferme Agro-Piscicole Saint Andre", 20, y);
  y += 8;
  doc.setFont("helvetica", "normal");
  doc.setFontSize(10);
  doc.text("Releve de notes — document non certifiant", 20, y);
  y += 3;
  doc.text("Abomey-Calavi, Benin", pageWidth - 20, y, { align: "right" });
  y += 10;

  doc.setFont("helvetica", "bold");
  doc.setFontSize(12);
  doc.text(input.examTitle || "Examen", 20, y);
  y += 7;
  doc.setFont("helvetica", "normal");
  doc.setFontSize(10);
  doc.text(`Candidat : ${input.candidateName || "—"}`, 20, y);
  y += 5;
  doc.text(`Type d'epreuve : ${input.examType === "MOCK" ? "Blanc" : "Officielle"}`, 20, y);
  y += 5;
  doc.text(`Soumis le : ${formatDate(input.submittedAt)}`, 20, y);
  y += 5;
  doc.text(`Corrige le : ${formatDate(input.gradedAt)}`, 20, y);
  y += 10;

  doc.setFont("helvetica", "bold");
  doc.text("Partie", 20, y);
  doc.text("Points", 110, y, { align: "right" });
  doc.text("Note", pageWidth - 20, y, { align: "right" });
  y += 2;
  doc.setDrawColor(180);
  doc.line(20, y, pageWidth - 20, y);
  y += 6;

  doc.setFont("helvetica", "normal");
  for (const part of input.parts) {
    if (y > 260) {
      doc.addPage();
      y = 20;
    }
    doc.text(`Partie ${part.order} — ${part.title}`, 20, y);
    doc.text(number(part.points), 110, y, { align: "right" });
    doc.text(number(part.score), pageWidth - 20, y, { align: "right" });
    y += 6;
  }

  y += 4;
  doc.line(20, y, pageWidth - 20, y);
  y += 8;
  doc.setFont("helvetica", "bold");
  doc.text(`Total : ${number(input.totalScore)} / ${number(input.maxScore)}`, 20, y);
  y += 6;
  doc.text(
    `Moyenne : ${number(input.finalScore)}% — Seuil de reussite : ${number(input.passingScore)}%`,
    20,
    y,
  );
  y += 6;
  doc.text(`Resultat : ${input.passed ? "Admis" : "Non admis"}`, 20, y);
  y += 14;

  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.text(
    "Ce releve reflete la copie corrigee. Seule l'attestation verifies par code fait foi.",
    20,
    y,
  );
  doc.text(
    `Genere le ${new Intl.DateTimeFormat("fr-FR", { dateStyle: "long", timeZone: "UTC" }).format(new Date())}`,
    20,
    y + 5,
  );

  return new Uint8Array(doc.output("arraybuffer"));
}
