import { vi, describe, it, expect, beforeEach } from "vitest";

const db = vi.hoisted(() => ({
  correction: vi.fn(),
  reclamation: vi.fn(),
  contact: vi.fn(),
  internship: vi.fn(),
  session: vi.fn(),
  attestation: vi.fn(),
  user: vi.fn(),
  overdue: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    correctionRequest: { count: db.correction },
    reclamation: { count: db.reclamation },
    contact: { count: db.contact },
    internshipRequest: { count: db.internship },
    examSession: { count: db.session },
    attestation: { count: db.attestation },
    user: { count: db.user },
  },
}));

const deps = vi.hoisted(() => ({ getAdminUser: vi.fn() }));
vi.mock("@/lib/auth", () => ({ getAdminUser: deps.getAdminUser }));

import { GET } from "../../app/api/admin/pending-counts/route";

const call = () => GET(new Request("http://localhost/api/admin/pending-counts"));

beforeEach(() => {
  vi.clearAllMocks();
  deps.getAdminUser.mockResolvedValue({ id: "admin-1" });
  for (const fn of Object.values(db)) fn.mockResolvedValue(0);
});

describe("GET /api/admin/pending-counts", () => {
  it("401 si non admin, sans interroger la base", async () => {
    deps.getAdminUser.mockResolvedValue(null);
    const res = await call();
    expect(res.status).toBe(401);
    expect(db.correction).not.toHaveBeenCalled();
  });

  it("compte uniquement les éléments à traiter de chaque file", async () => {
    db.correction.mockResolvedValue(3);
    db.reclamation.mockResolvedValue(2);
    db.contact.mockResolvedValue(5);
    db.internship.mockResolvedValue(1);
    db.session.mockResolvedValue(4);
    db.attestation.mockResolvedValue(7);
    db.user.mockResolvedValue(6);
    const res = await call();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      corrections: 3,
      reclamations: 2,
      contacts: 5,
      internships: 1,
      submissions: 4,
      attestations: 7,
      identities: 6,
      sessionsOverdue: 4,
    });
    expect(db.correction).toHaveBeenCalledWith({ where: { status: "PENDING" } });
    expect(db.reclamation).toHaveBeenCalledWith({ where: { type: "RECLAMATION", status: "PENDING" } });
    expect(db.contact).toHaveBeenCalledWith({ where: { status: "UNREAD" } });
    expect(db.session).toHaveBeenCalledWith({ where: { status: "PENDING_REVIEW" } });
    expect(db.session).toHaveBeenCalledWith({
      where: {
        status: { in: ["IN_PROGRESS", "PENDING"] },
        expiresAt: { lt: expect.any(Date) },
      },
    });
    expect(db.attestation).toHaveBeenCalledWith({ where: { status: "PENDING", deletedAt: null } });
    expect(db.user).toHaveBeenCalledWith({ where: { identityStatus: "PENDING" } });
  });

  it("renvoie null (pas 0) pour une file dont le comptage échoue", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    db.contact.mockRejectedValue(new Error("db down"));
    db.correction.mockResolvedValue(2);
    const body = await (await call()).json();
    expect(body.contacts).toBeNull();
    expect(body.corrections).toBe(2);
  });
});
