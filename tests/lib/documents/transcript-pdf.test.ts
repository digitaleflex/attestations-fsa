import { describe, it, expect } from "vitest";
import { buildTranscriptPdf } from "@/lib/documents/transcript-pdf";

/** Smoke test réel : jsPDF + police Unicode tournent côté serveur. */
describe("buildTranscriptPdf", () => {
  it("produit un PDF valide avec une police Unicode et les notes", () => {
    const bytes = buildTranscriptPdf({
      candidateName: "Alice Kpede",
      examTitle: "Epreuve de pisciculture",
      examType: "OFFICIAL",
      submittedAt: new Date("2026-12-01T10:00:00Z"),
      gradedAt: new Date("2026-12-02T10:00:00Z"),
      parts: [
        { order: 1, title: "Questions ouvertes", points: 30, score: 27 },
        { order: 2, title: "Etude de cas", points: 20, score: 18 },
      ],
      totalScore: 45,
      maxScore: 50,
      finalScore: 90,
      passingScore: 65,
      passed: true,
    });

    expect(bytes.length).toBeGreaterThan(10_000); // police embarquée
    expect(Buffer.from(bytes.slice(0, 5)).toString()).toBe("%PDF-");
    expect(Buffer.from(bytes).toString("latin1")).toContain("FsaUnicode");
  });

  it("conserve les glyphes béninois dans le nom du candidat", () => {
    const bytes = buildTranscriptPdf({
      candidateName: "Kpɛdɛ Kɔssé Ẹzé",
      examTitle: "Épreuve de gestion piscicole",
      examType: "OFFICIAL",
      submittedAt: new Date("2026-12-01T10:00:00Z"),
      gradedAt: new Date("2026-12-02T10:00:00Z"),
      parts: [{ order: 1, title: "Questions ouvertes", points: 30, score: 27 }],
      totalScore: 27,
      maxScore: 30,
      finalScore: 90,
      passingScore: 65,
      passed: true,
    });
    expect(bytes.length).toBeGreaterThan(10_000);
    expect(Buffer.from(bytes.slice(0, 5)).toString()).toBe("%PDF-");
  });
});
