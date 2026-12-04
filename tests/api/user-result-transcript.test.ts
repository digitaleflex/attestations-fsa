import { vi, describe, it, expect, beforeEach } from "vitest";
import { makeRequest } from "../helpers/request";

const db = vi.hoisted(() => ({
  sessionFindUnique: vi.fn(),
  userFindUnique: vi.fn(),
  attestationFindFirst: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    examSession: { findUnique: db.sessionFindUnique },
    user: { findUnique: db.userFindUnique },
    attestation: { findFirst: db.attestationFindFirst },
  },
}));

const deps = vi.hoisted(() => ({
  getCurrentUser: vi.fn(),
  buildTranscriptPdf: vi.fn(),
}));

vi.mock("@/lib/auth", () => ({ getCurrentUser: deps.getCurrentUser }));
vi.mock("@/lib/documents/transcript-pdf", () => ({
  buildTranscriptPdf: deps.buildTranscriptPdf,
}));

import { GET } from "../../app/api/user/results/[id]/transcript/route";

function callTranscript() {
  return GET(makeRequest(undefined), {
    params: Promise.resolve({ id: "session-1" }),
  });
}

function stubSession(overrides: Record<string, unknown> = {}) {
  db.sessionFindUnique.mockResolvedValue({
    id: "session-1",
    userId: "user-1",
    status: "GRADED",
    scorePart1: 15,
    totalScore: 25,
    finalScore: 50,
    submittedAt: new Date("2026-12-01T10:00:00Z"),
    gradedAt: new Date("2026-12-02T10:00:00Z"),
    answers: { _customBareme: { totalMax: 50 } },
    exam: {
      id: "exam-1",
      title: "Épreuve de pisciculture",
      type: "OFFICIAL",
      showResults: true,
      passingScore: 65,
      part1Points: 20,
      part2Points: 30,
      parts: [
        { id: "part-1", order: 1, title: "Questions ouvertes", points: 30 },
      ],
    },
    ...overrides,
  } as never);
}

beforeEach(() => {
  vi.clearAllMocks();
  deps.getCurrentUser.mockResolvedValue({ id: "user-1", name: "Alice" } as never);
  db.userFindUnique.mockResolvedValue({
    name: "Alice",
    identityStatus: "VERIFIED",
  } as never);
  db.attestationFindFirst.mockResolvedValue({ status: "VALIDATED" } as never);
  deps.buildTranscriptPdf.mockReturnValue(new Uint8Array([37, 80, 68, 70]));
  stubSession();
});

describe("GET /api/user/results/[id]/transcript — déverrouillage", () => {
  it("401 si non authentifié", async () => {
    deps.getCurrentUser.mockResolvedValue(null as never);
    const res = await callTranscript();
    expect(res.status).toBe(401);
  });

  it("404 si la session n'existe pas", async () => {
    db.sessionFindUnique.mockResolvedValue(null as never);
    expect((await callTranscript()).status).toBe(404);
  });

  it("403 si la session appartient à un autre candidat", async () => {
    stubSession({ userId: "other-user" });
    expect((await callTranscript()).status).toBe(403);
    expect(deps.buildTranscriptPdf).not.toHaveBeenCalled();
  });

  it("403 IDENTITY_NOT_VERIFIED sans générer le PDF", async () => {
    db.userFindUnique.mockResolvedValue({ name: "Alice", identityStatus: "PENDING" } as never);
    const res = await callTranscript();
    expect(res.status).toBe(403);
    expect((await res.json()).code).toBe("IDENTITY_NOT_VERIFIED");
    expect(deps.buildTranscriptPdf).not.toHaveBeenCalled();
  });

  it("403 RESULTS_NOT_PUBLISHED tant que showResults=false", async () => {
    stubSession({
      exam: {
        id: "exam-1",
        title: "Épreuve",
        type: "OFFICIAL",
        showResults: false,
        passingScore: 65,
        part1Points: 20,
        parts: [],
      },
    });
    const res = await callTranscript();
    expect(res.status).toBe(403);
    expect((await res.json()).code).toBe("RESULTS_NOT_PUBLISHED");
    expect(deps.buildTranscriptPdf).not.toHaveBeenCalled();
  });

  it("200 PDF téléchargeable quand identité vérifiée et notes publiées", async () => {
    const res = await callTranscript();
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("application/pdf");
    expect(res.headers.get("content-disposition")).toContain("attachment");
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(deps.buildTranscriptPdf).toHaveBeenCalledTimes(1);
    expect(deps.buildTranscriptPdf.mock.calls[0][0]).toMatchObject({
      candidateName: "Alice",
      finalScore: 50,
      passed: false,
      parts: [{ order: 1, title: "Questions ouvertes", points: 30 }],
    });
  });
});
