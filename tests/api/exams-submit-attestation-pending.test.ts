/**
 * Vague 2 (2.5) — échec d'émission remonté au candidat et aux admins.
 *
 * Une soumission acceptée reste 201 : l'attestation non émise est signalée par
 * `attestationPending`, sans exposer le message technique brut. Les refus
 * intentionnels (identité non vérifiée, attestation récupérée/révoquée) ne
 * déclenchent ni notification « en attente » ni remontée admin — seul
 * l'accusé de réception systématique (« Copie bien reçue ») est envoyé.
 */
import { vi, describe, it, expect, beforeEach } from "vitest";

const db = vi.hoisted(() => ({
  examFindUnique: vi.fn(),
  examPartFindFirst: vi.fn(),
  examPartFindMany: vi.fn(),
  sessionFindFirst: vi.fn(),
  sessionUpdateMany: vi.fn(),
  enrollmentFindUnique: vi.fn(),
  userFindUnique: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    // #474 — callback de transaction rejouée sur les mocks partagés.
    $transaction: (fn: (tx: unknown) => Promise<unknown>) =>
      fn({
        examSession: {
          updateMany: (...args: unknown[]) => db.sessionUpdateMany(...args),
          findFirst: (...args: unknown[]) => db.sessionFindFirst(...args),
        },
        auditLog: { create: vi.fn() },
      }),
    exam: { findUnique: db.examFindUnique },
    examPart: {
      findFirst: db.examPartFindFirst,
      findMany: db.examPartFindMany,
    },
    examSession: {
      findFirst: db.sessionFindFirst,
      updateMany: db.sessionUpdateMany,
    },
    examEnrollment: { findUnique: db.enrollmentFindUnique },
    user: { findUnique: db.userFindUnique },
  },
}));

const deps = vi.hoisted(() => ({
  getCurrentUser: vi.fn(),
  getAdminUser: vi.fn(),
  applyRateLimitByUser: vi.fn(),
  createAuditLog: vi.fn(),
  deleteDraft: vi.fn(),
  issueExamAttestation: vi.fn(),
  createNotification: vi.fn(),
  notifyAllAdmins: vi.fn(),
}));

vi.mock("@/lib/auth", () => ({
  getCurrentUser: deps.getCurrentUser,
  getAdminUser: deps.getAdminUser,
}));
vi.mock("@/lib/rate-limit", () => ({
  applyRateLimitByUser: deps.applyRateLimitByUser,
}));
vi.mock("@/lib/audit", () => ({ createAuditLog: deps.createAuditLog }));
vi.mock("@/lib/exam-draft", () => ({ deleteDraft: deps.deleteDraft }));
vi.mock("@/lib/attestations/issue", () => ({
  issueExamAttestation: deps.issueExamAttestation,
}));
vi.mock("@/lib/notifications", () => ({
  createNotification: deps.createNotification,
  notifyAllAdmins: deps.notifyAllAdmins,
}));

import { POST } from "../../app/api/exams/[id]/submit/route";

function callSubmit() {
  return POST(
    new Request("http://localhost/api/exams/exam-1/submit", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ answers: { q1: "o1" } }),
    }),
    { params: Promise.resolve({ id: "exam-1" }) },
  );
}

beforeEach(() => {
  vi.resetAllMocks();
  deps.getCurrentUser.mockResolvedValue({ id: "user-1" } as never);
  deps.getAdminUser.mockResolvedValue(null as never);
  deps.applyRateLimitByUser.mockResolvedValue({ allowed: true } as never);
  deps.createAuditLog.mockResolvedValue(undefined as never);
  deps.deleteDraft.mockResolvedValue(true as never);
  deps.createNotification.mockResolvedValue({ id: "notif-1" } as never);
  deps.notifyAllAdmins.mockResolvedValue([] as never);
  deps.issueExamAttestation.mockResolvedValue({ created: true } as never);
  db.enrollmentFindUnique.mockResolvedValue({
    id: "enrollment-1",
    status: "ACTIVE",
  } as never);
  db.userFindUnique.mockResolvedValue({ identityStatus: "VERIFIED" } as never);
  db.examFindUnique.mockResolvedValue({
    id: "exam-1",
    status: "PUBLISHED",
    scheduledAt: new Date(Date.now() - 60_000),
    type: "OFFICIAL",
    duration: 3600,
    part1Points: 20,
    part2Points: 0,
    part3Points: 0,
    part1Enabled: true,
    part2Enabled: false,
    part3Enabled: false,
    totalPoints: 20,
    passingScore: 65,
    formationId: "formation-1",
    showResults: true,
  } as never);
  // QCM seul → GRADED et éligible à l'émission.
  db.examPartFindFirst.mockResolvedValue({
    points: 20,
    questions: [
      { id: "q1", type: "SINGLE_CHOICE", options: [{ id: "o1", isCorrect: true }] },
    ],
  } as never);
  db.examPartFindMany.mockResolvedValue([
    {
      id: "part-1",
      type: "QCM",
      points: 20,
      questions: [
        { id: "q1", type: "SINGLE_CHOICE", options: [{ id: "o1", isCorrect: true }] },
      ],
    },
  ] as never);
  // La 2e lecture post-écriture renvoie la session corrigée.
  db.sessionFindFirst
    .mockResolvedValueOnce({
      id: "session-1",
      startedAt: new Date(Date.now() - 60_000),
      status: "IN_PROGRESS",
      submittedAt: null,
      expiresAt: new Date(Date.now() + 1_800_000),
    } as never)
    .mockResolvedValueOnce({
      id: "session-1",
      status: "GRADED",
      scorePart1: 20,
      totalScore: 20,
      finalScore: 100,
    } as never);
  db.sessionUpdateMany.mockResolvedValue({ count: 1 } as never);
});

describe("POST /submit — échec technique d'émission (vague 2 — 2.5)", () => {
  it("201 + attestationPending, notification candidat et remontée admin sans message brut", async () => {
    deps.issueExamAttestation.mockResolvedValue({
      created: false,
      error: "PDF_GENERATION: /srv/secrets/attestations/key.pem introuvable",
    } as never);

    const res = await callSubmit();
    const body = await res.json();

    expect(res.status).toBe(201);
    expect(body.attestationPending).toBe(true);
    expect(body.attestationState).toBe("PENDING_RETRY");
    expect(deps.createAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "ATTESTATION_ISSUE_STATE",
        resource: "ATTESTATION",
        resourceId: "session-1",
        newValue: expect.objectContaining({
          state: "PENDING_RETRY",
          reason: "PDF_GENERATION_FAILED",
          retryable: true,
        }),
      }),
    );
    expect(JSON.stringify(body)).not.toContain("key.pem");
    expect(JSON.stringify(body)).not.toContain("PDF_GENERATION");
    expect(deps.createNotification).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: "user-1",
        type: "GENERAL",
        title: "Attestation en attente",
        link: "/attestations",
      }),
    );
    expect(deps.createNotification.mock.calls[0][0].message).not.toContain("key.pem");
    expect(deps.notifyAllAdmins).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "GENERAL",
        title: "Émission d'attestation en échec",
        metadata: { sessionId: "session-1", reason: "PDF_GENERATION" },
      }),
    );
    expect(deps.notifyAllAdmins.mock.calls[0][0].message).not.toContain("key.pem");
  });

  it("une panne d'émission (exception) reste une soumission acceptée et remontée", async () => {
    deps.issueExamAttestation.mockRejectedValue(new Error("storage down: s3://private"));

    const res = await callSubmit();
    const body = await res.json();

    expect(res.status).toBe(201);
    expect(body.attestationPending).toBe(true);
    // Notification « en attente » (émission) + accusé de réception systématique.
    expect(deps.createNotification).toHaveBeenCalledTimes(2);
    expect(deps.createNotification).toHaveBeenCalledWith(
      expect.objectContaining({ title: "Copie bien reçue ✅", link: "/results" }),
    );
    expect(deps.notifyAllAdmins).toHaveBeenCalledTimes(1);
    expect(deps.notifyAllAdmins).toHaveBeenCalledWith(
      expect.objectContaining({
        metadata: { sessionId: "session-1", reason: "TECHNICAL" },
      }),
    );
  });

  it.each([
    ["PDF", "PDF_GENERATION"],
    ["scellement", "SEAL"],
    ["Aucune formation", "FORMATION"],
  ] as const)("le motif %s est transmis aux admins sous un code générique", async (error, reason) => {
    deps.issueExamAttestation.mockResolvedValue({ created: false, error } as never);

    const res = await callSubmit();

    expect(res.status).toBe(201);
    expect((await res.json()).attestationPending).toBe(true);
    expect(deps.notifyAllAdmins).toHaveBeenCalledWith(
      expect.objectContaining({
        metadata: { sessionId: "session-1", reason },
      }),
    );
  });
});

describe("POST /submit — refus intentionnel : aucune notification (vague 2 — 2.5)", () => {
  it("IDENTITY_NOT_VERIFIED : le rattrapage préviendra, pas de drapeau pending", async () => {
    deps.issueExamAttestation.mockResolvedValue({
      created: false,
      error: "IDENTITY_NOT_VERIFIED : vérifiez votre identité",
    } as never);

    const res = await callSubmit();
    const body = await res.json();

    expect(res.status).toBe(201);
    expect(body.attestationPending).toBeUndefined();
    // Seul l'accusé de réception : pas de notification « en attente », pas de remontée.
    expect(deps.createNotification).toHaveBeenCalledTimes(1);
    expect(deps.createNotification).toHaveBeenCalledWith(
      expect.objectContaining({ title: "Copie bien reçue ✅", link: "/results" }),
    );
    expect(deps.notifyAllAdmins).not.toHaveBeenCalled();
  });

  it("identité incomplète : refus métier journalisé, pas de reprise technique", async () => {
    deps.issueExamAttestation.mockResolvedValue({
      created: false,
      reason: "IDENTITY_INCOMPLETE",
      error: "Identité incomplète : nom, date et lieu de naissance sont requis.",
    } as never);

    const res = await callSubmit();
    const body = await res.json();

    expect(res.status).toBe(201);
    expect(body.attestationPending).toBeUndefined();
    expect(body.attestationState).toBe("WAITING_IDENTITY");
    expect(deps.createNotification).toHaveBeenCalledTimes(1);
    expect(deps.createNotification).toHaveBeenCalledWith(
      expect.objectContaining({ title: "Copie bien reçue ✅", link: "/results" }),
    );
    expect(deps.notifyAllAdmins).not.toHaveBeenCalled();
    expect(deps.createAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "ATTESTATION_ISSUE_STATE",
        newValue: expect.objectContaining({
          state: "WAITING_IDENTITY",
          reason: "IDENTITY_INCOMPLETE",
          retryable: false,
        }),
      }),
    );
  });

  it("attestation récupérée/révoquée (skipped) : ni notification ni remontée", async () => {
    deps.issueExamAttestation.mockResolvedValue({
      created: false,
      skipped: true,
      error: "Réémission refusée : attestation récupérée ou révoquée.",
    } as never);

    const res = await callSubmit();
    const body = await res.json();

    expect(res.status).toBe(201);
    expect(body.attestationPending).toBeUndefined();
    expect(deps.createNotification).toHaveBeenCalledTimes(1);
    expect(deps.createNotification).toHaveBeenCalledWith(
      expect.objectContaining({ title: "Copie bien reçue ✅", link: "/results" }),
    );
    expect(deps.notifyAllAdmins).not.toHaveBeenCalled();
  });

  it("émission réussie : état ISSUED journalisé, aucune notification « en attente »", async () => {
    const res = await callSubmit();
    const body = await res.json();

    expect(res.status).toBe(201);
    expect(body.attestationPending).toBeUndefined();
    expect(body.attestationState).toBe("ISSUED");
    expect(deps.createNotification).toHaveBeenCalledTimes(1);
    expect(deps.createNotification).toHaveBeenCalledWith(
      expect.objectContaining({ title: "Copie bien reçue ✅", link: "/results" }),
    );
    expect(deps.notifyAllAdmins).not.toHaveBeenCalled();
    expect(deps.createAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "ATTESTATION_ISSUE_STATE",
        newValue: expect.objectContaining({
          state: "ISSUED",
          reason: "ISSUED",
          retryable: false,
        }),
      }),
    );
  });

  it("accusé de réception avec rappel pièce d'identité si non vérifiée", async () => {
    db.userFindUnique.mockResolvedValue({ identityStatus: "PENDING" } as never);

    const res = await callSubmit();
    const body = await res.json();

    expect(res.status).toBe(201);
    expect(deps.createNotification).toHaveBeenCalledWith(
      expect.objectContaining({
        title: "Copie bien reçue ✅",
        message: expect.stringContaining("pièce d'identité"),
      }),
    );
    expect(body.attestationPending).toBeUndefined();
  });
});
