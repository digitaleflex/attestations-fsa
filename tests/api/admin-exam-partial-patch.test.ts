import { vi, describe, it, expect, beforeEach } from "vitest";

const db = vi.hoisted(() => ({
  examFindUnique: vi.fn(),
  examUpdate: vi.fn(),
  sessionFindFirst: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    exam: { findUnique: db.examFindUnique, update: db.examUpdate },
    examSession: { findFirst: db.sessionFindFirst },
  },
}));

const deps = vi.hoisted(() => ({
  getAdminUser: vi.fn(),
  createAuditLog: vi.fn(),
  revalidateTag: vi.fn(),
}));

vi.mock("@/lib/auth", () => ({ getAdminUser: deps.getAdminUser }));
vi.mock("@/lib/audit", () => ({ createAuditLog: deps.createAuditLog }));
vi.mock("next/cache", () => ({ revalidateTag: deps.revalidateTag }));

import { PATCH } from "../../app/api/admin/exams/[id]/route";

function callPatch(body: unknown) {
  const request = new Request("http://localhost/api/admin/exams/exam-1", {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  return PATCH(request as never, { params: Promise.resolve({ id: "exam-1" }) });
}

const SUMMARY_FIELDS = [
  "totalPoints", "part1Enabled", "part2Enabled", "part3Enabled",
  "part1Questions", "part2Questions", "part1Points", "part2Points",
  "part3Points", "part3Mode", "part3Subject", "parts",
];

beforeEach(() => {
  vi.clearAllMocks();
  deps.getAdminUser.mockResolvedValue({ id: "admin-1" } as never);
  deps.createAuditLog.mockResolvedValue(undefined as never);
  db.examFindUnique.mockResolvedValue({
    id: "exam-1",
    status: "SCHEDULED",
    scheduledAt: new Date("2026-12-05T15:30:00Z"),
    opensOn: new Date("2026-12-04T23:00:00Z"),
  } as never);
  db.sessionFindFirst.mockResolvedValue(null as never);
  db.examUpdate.mockImplementation(async ({ data }: { data: unknown }) => ({ id: "exam-1", ...(data as object) }));
});

describe("PATCH /api/admin/exams/[id] — mise à jour partielle", () => {
  it("une PATCH duration seule n'écrase pas les champs récapitulatifs", async () => {
    const res = await callPatch({ duration: 3330 });
    expect(res.status).toBe(200);
    expect((await res.json() as { duration: number }).duration).toBe(3330);

    const data = db.examUpdate.mock.calls[0][0].data;
    expect(data.duration).toBe(3330);
    for (const field of SUMMARY_FIELDS) {
      expect(data).not.toHaveProperty(field);
    }
    expect(deps.createAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({ action: "EXAM_UPDATED", resourceId: "exam-1" }),
    );
    expect(deps.revalidateTag).toHaveBeenCalledWith("exams", { expire: 0 });
  });

  it("une PATCH avec parts recalcule bien les champs récapitulatifs", async () => {
    const res = await callPatch({
      duration: 3330,
      parts: [
        { title: "QCM", type: "QCM", enabled: true, points: 20, order: 1, questions: [] },
        { title: "Ouvert", type: "OPEN", enabled: true, points: 10, order: 2, questions: [] },
      ],
    });
    expect(res.status).toBe(200);

    const data = db.examUpdate.mock.calls[0][0].data;
    expect(data.totalPoints).toBe(30);
    expect(data.part1Points).toBe(20);
    expect(data.part2Points).toBe(10);
    expect(data.part3Points).toBe(0);
    expect(data.part1Enabled).toBe(true);
    expect(data.part2Enabled).toBe(true);
    expect(data.part3Enabled).toBe(false);
    expect(data.parts).toBeDefined();
  });
});
