/**
 * Relevé de notes PDF serveur (document dérivé, non certifiant).
 *
 * Le PDF n'est JAMAIS généré côté navigateur : cette fonction tourne côté
 * serveur, juste avant la réponse HTTP, et aucun fichier n'est persisté
 * (le relevé est recalculé à partir de la session corrigée, ce qui évite
 * toute divergence avec la note publiée). L'accès est vérifié par la route
 * AVANT tout appel ici (`lib/documents/access.ts`).
 *
 * Une police Unicode est embarquée : les polices standard de jsPDF (Helvetica)
 * n'ont pas les glyphes des noms béninois (ɛ, ɔ, ẹ, accents) et les dégradaient
 * silencieusement. La police est chargée une seule fois par processus.
 */
import fs from "node:fs";
import path from "node:path";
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

const FONT_NAME = "FsaUnicode";
const FONT_FILE = "DejaVuSans.ttf";
const FONT_PATH = path.join(process.cwd(), "assets", "fonts", FONT_FILE);
let cachedFont: string | null | undefined;

function loadUnicodeFont(): string | null {
  if (cachedFont !== undefined) return cachedFont;
  try {
    cachedFont = fs.readFileSync(FONT_PATH).toString("base64");
  } catch (error) {
    console.error("[TRANSCRIPT_FONT_MISSING]", FONT_PATH, error);
    cachedFont = null;
  }
  return cachedFont;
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
  const font = loadUnicodeFont();
  if (font) {
    doc.addFileToVFS(FONT_FILE, font);
    doc.addFont(FONT_FILE, FONT_NAME, "normal");
    doc.addFont(FONT_FILE, FONT_NAME, "bold");
    doc.setFont(FONT_NAME, "normal");
  } else {
    doc.setFont("helvetica", "normal");
  }
  const bold = () => doc.setFont(font ? FONT_NAME : "helvetica", "bold");
  const regular = () => doc.setFont(font ? FONT_NAME : "helvetica", "normal");

  const pageWidth = doc.internal.pageSize.getWidth();
  let y = 20;

  bold();
  doc.setFontSize(16);
  doc.text("Ferme Agro-Piscicole Saint André", 20, y);
  y += 8;
  regular();
  doc.setFontSize(10);
  doc.text("Relevé de notes — document non certifiant", 20, y);
  y += 3;
  doc.text("Abomey-Calavi, Bénin", pageWidth - 20, y, { align: "right" });
  y += 10;

  bold();
  doc.setFontSize(12);
  doc.text(input.examTitle || "Examen", 20, y);
  y += 7;
  regular();
  doc.setFontSize(10);
  doc.text(`Candidat : ${input.candidateName || "—"}`, 20, y);
  y += 5;
  doc.text(
    `Type d'épreuve : ${input.examType === "MOCK" ? "Blanc" : "Officielle"}`,
    20,
    y,
  );
  y += 5;
  doc.text(`Soumis le : ${formatDate(input.submittedAt)}`, 20, y);
  y += 5;
  doc.text(`Corrigé le : ${formatDate(input.gradedAt)}`, 20, y);
  y += 10;

  bold();
  doc.text("Partie", 20, y);
  doc.text("Points", 110, y, { align: "right" });
  doc.text("Note", pageWidth - 20, y, { align: "right" });
  y += 2;
  doc.setDrawColor(180);
  doc.line(20, y, pageWidth - 20, y);
  y += 6;

  regular();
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
  bold();
  doc.text(`Total : ${number(input.totalScore)} / ${number(input.maxScore)}`, 20, y);
  y += 6;
  doc.text(
    `Moyenne : ${number(input.finalScore)}% — Seuil de réussite : ${number(input.passingScore)}%`,
    20,
    y,
  );
  y += 6;
  doc.text(`Résultat : ${input.passed ? "Admis" : "Non admis"}`, 20, y);
  y += 14;

  regular();
  doc.setFontSize(9);
  doc.text(
    "Ce relevé reflète la copie corrigée. Seule l'attestation vérifiable par code fait foi.",
    20,
    y,
  );
  doc.text(
    `Généré le ${new Intl.DateTimeFormat("fr-FR", { dateStyle: "long", timeZone: "UTC" }).format(new Date())}`,
    20,
    y + 5,
  );

  return new Uint8Array(doc.output("arraybuffer"));
}
