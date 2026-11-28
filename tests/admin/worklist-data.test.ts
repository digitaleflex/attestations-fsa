import { vi, describe, it, expect, beforeEach } from "vitest";

const m = vi.hoisted(() => {
  const model = () => ({ count: vi.fn(), findMany: vi.fn() });
  return {
    correctionRequest: model(),
    reclamation: model(),
    contact: model(),
    internshipRequest: model(),
    examSession: model(),
  };
});
vi.mock("@/lib/prisma", () => ({ prisma: m }));

import { getWorkQueues, WORKLIST_PER_QUEUE } from "@/lib/admin/worklist-data";

const d = (iso: string) => new Date(iso);

beforeEach(() => {
  vi.clearAllMocks();
  for (const model of Object.values(m)) {
    model.count.mockResolvedValue(0);
    model.findMany.mockResolvedValue([]);
  }
});

describe("getWorkQueues", () => {
  it("renvoie les cinq files, vides mais lisibles (total 0, items [])", async () => {
    const queues = await getWorkQueues();
    expect(queues.map((q) => q.key)).toEqual([
      "submissions", "corrections", "reclamations", "internships", "contacts",
    ]);
    expect(queues.every((q) => q.total === 0 && q.items?.length === 0)).toBe(true);
  });

  it("demande les plus anciens en premier et limite le nombre d'éléments", async () => {
    await getWorkQueues();
    expect(m.contact.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ orderBy: { createdAt: "asc" }, take: WORKLIST_PER_QUEUE, where: { status: "UNREAD" } }),
    );
    expect(m.examSession.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ orderBy: { submittedAt: "asc" }, where: { status: "PENDING_REVIEW" } }),
    );
  });

  it("n'extrait aucune donnée de contact (ni email ni téléphone ni message)", async () => {
    await getWorkQueues();
    const selects = [m.contact, m.internshipRequest, m.reclamation, m.correctionRequest, m.examSession]
      .map((model) => JSON.stringify(model.findMany.mock.calls[0][0].select));
    for (const sel of selects) expect(sel).not.toMatch(/email|phone|message|cvKey|cvUrl/);
  });

  it("mappe les lignes vers des éléments avec lien et ancienneté", async () => {
    m.internshipRequest.count.mockResolvedValue(2);
    m.internshipRequest.findMany.mockResolvedValue([
      { id: "i2", fullName: "Bob", position: "Stagiaire", createdAt: d("2026-11-27T00:00:00Z") },
      { id: "i1", fullName: "Alice", position: "Aquaculture", createdAt: d("2026-11-20T00:00:00Z") },
    ]);
    const q = (await getWorkQueues()).find((x) => x.key === "internships")!;
    expect(q.total).toBe(2);
    expect(q.items?.map((i) => i.id)).toEqual(["i1", "i2"]); // plus ancien d'abord
    expect(q.items?.[0]).toMatchObject({ title: "Alice", subtitle: "Aquaculture", href: "/admin/internships" });
  });

  it("utilise la date de soumission d'une copie, avec repli sur le début", async () => {
    m.examSession.count.mockResolvedValue(1);
    m.examSession.findMany.mockResolvedValue([
      { id: "s1", submittedAt: null, startedAt: d("2026-11-25T08:00:00Z"), candidate: { name: "Carl" }, exam: { title: "QCM" } },
    ]);
    const q = (await getWorkQueues()).find((x) => x.key === "submissions")!;
    expect(q.items?.[0].since).toEqual(d("2026-11-25T08:00:00Z"));
    expect(q.items?.[0].href).toBe("/admin/submissions/s1");
  });

  it("marque une file en échec comme indisponible (null), sans faire échouer les autres", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    m.contact.count.mockRejectedValue(new Error("db"));
    m.correctionRequest.count.mockResolvedValue(4);
    const queues = await getWorkQueues();
    const contacts = queues.find((x) => x.key === "contacts")!;
    expect(contacts.total).toBeNull();
    expect(contacts.items).toBeNull();
    expect(queues.find((x) => x.key === "corrections")!.total).toBe(4);
  });
});
