import { vi, describe, it, expect, beforeEach } from "vitest";

const db = vi.hoisted(() => ({
  userFindMany: vi.fn(),
  auditFindMany: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    user: { findMany: db.userFindMany },
    auditLog: { findMany: db.auditFindMany },
  },
}));

const deps = vi.hoisted(() => ({
  getAdminUser: vi.fn(),
  createNotification: vi.fn(),
  sendGeneral: vi.fn(),
  applyRateLimit: vi.fn(),
  createAuditLog: vi.fn(),
  storageGet: vi.fn(),
  requireOwned: vi.fn(),
}));

vi.mock("@/lib/auth", () => ({ getAdminUser: deps.getAdminUser }));
vi.mock("@/lib/notifications", () => ({
  createNotification: deps.createNotification,
}));
vi.mock("@/lib/email", () => ({
  emailService: { sendGeneralNotification: deps.sendGeneral },
}));
vi.mock("@/lib/rate-limit", () => ({
  applyRateLimit: deps.applyRateLimit,
}));
vi.mock("@/lib/audit", () => ({ createAuditLog: deps.createAuditLog }));
vi.mock("@/lib/storage", () => ({ getStorage: () => ({ get: deps.storageGet }) }));
vi.mock("@/lib/storage/registry", () => ({ requireOwnedObject: (...a: unknown[]) => deps.requireOwned(...a) }));

import { POST, GET } from "../../app/api/admin/notifications/bulk/route";

function callPost(body: unknown) {
  return POST(
    new Request("http://localhost/api/admin/notifications/bulk", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }),
  );
}

function callGet() {
  return GET(new Request("http://localhost/api/admin/notifications/bulk"));
}

beforeEach(() => {
  vi.clearAllMocks();
  deps.getAdminUser.mockResolvedValue({ id: "admin-1" } as never);
  deps.createNotification.mockResolvedValue(undefined as never);
  deps.sendGeneral.mockResolvedValue({ success: true } as never);
  deps.applyRateLimit.mockResolvedValue({ allowed: true } as never);
  deps.createAuditLog.mockResolvedValue(undefined as never);
  deps.storageGet.mockResolvedValue(Buffer.from("%PDF-test"));
  deps.requireOwned.mockResolvedValue({ key: "temporary/doc.pdf", purpose: "temporary" } as never);
  db.userFindMany.mockResolvedValue([
    { id: "user-1", email: "a@b.c", name: "Alice" },
    { id: "user-2", email: "d@e.f", name: "Bob" },
  ] as never);
  db.auditFindMany.mockResolvedValue([] as never);
});

describe("POST /api/admin/notifications/bulk", () => {
  it("401 si non admin", async () => {
    deps.getAdminUser.mockResolvedValue(null as never);
    const res = await callPost({ title: "Titre", message: "Message" });
    expect(res.status).toBe(401);
  });

  it("400 si titre ou message manquant / trop court", async () => {
    const res = await callPost({ title: "T" });
    expect(res.status).toBe(400);
    expect(db.userFindMany).not.toHaveBeenCalled();
  });

  it("404 si aucun candidat", async () => {
    db.userFindMany.mockResolvedValue([] as never);
    const res = await callPost({ title: "Titre", message: "Message" });
    expect(res.status).toBe(404);
  });

  it("envoie la notification à tous les candidats + audit", async () => {
    const res = await callPost({ title: "Titre", message: "Message" });
    expect(res.status).toBe(200);
    expect(deps.createNotification).toHaveBeenCalledTimes(2);
    expect(deps.sendGeneral).not.toHaveBeenCalled();
    expect(deps.createAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "BULK_ACTION",
        newValue: expect.objectContaining({ type: "ADMIN_BULK_NOTIFICATION", count: 2 }),
      }),
    );
    const body = await res.json();
    expect(body.count).toBe(2);
  });

  it("cible des candidats précis via userIds", async () => {
    const res = await callPost({ title: "Titre", message: "Message", userIds: ["user-1"] });
    expect(res.status).toBe(200);
    expect(db.userFindMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: { in: ["user-1"] } } }),
    );
    expect(deps.createAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        newValue: expect.objectContaining({ targeted: true }),
      }),
    );
  });

  it("400 si plus de 50 destinataires précis", async () => {
    const res = await callPost({
      title: "Titre",
      message: "Message",
      userIds: Array.from({ length: 51 }, (_, i) => `u${i}`),
    });
    expect(res.status).toBe(400);
    expect(db.userFindMany).not.toHaveBeenCalled();
  });

  it("e-mails : compte les échecs sans abattre les autres", async () => {
    deps.sendGeneral
      .mockResolvedValueOnce({ success: true } as never)
      .mockResolvedValueOnce({ success: false } as never);
    const res = await callPost({ title: "Titre", message: "Message", sendEmail: true });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toMatchObject({ emailed: 1, failed: 1 });
  });

  it("pièce jointe : jointe à l'e-mail, mentionnée, auditée", async () => {
    const res = await callPost({
      title: "Titre",
      message: "Message",
      sendEmail: true,
      attachmentKey: "temporary/doc.pdf",
      attachmentName: "officiel.pdf",
    });
    expect(res.status).toBe(200);
    expect(deps.requireOwned).toHaveBeenCalled();
    expect(deps.storageGet).toHaveBeenCalledWith("temporary/doc.pdf");
    expect(deps.sendGeneral).toHaveBeenCalledWith(
      expect.anything(),
      expect.anything(),
      expect.anything(),
      expect.anything(),
      { attachments: [{ filename: "officiel.pdf", content: expect.any(Buffer) }] },
    );
    expect(deps.createNotification).toHaveBeenCalledWith(
      expect.objectContaining({ message: expect.stringContaining("officiel.pdf") }),
    );
    expect(deps.createAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        newValue: expect.objectContaining({ attachmentName: "officiel.pdf" }),
      }),
    );
  });

  it("400 si le document joint est introuvable", async () => {
    deps.requireOwned.mockRejectedValue(new Error("absent"));
    const res = await callPost({ title: "Titre", message: "Message", attachmentKey: "temporary/x.pdf" });
    expect(res.status).toBe(400);
    expect(deps.sendGeneral).not.toHaveBeenCalled();
  });

  it("400 si le document joint n'est pas PDF", async () => {
    const res = await callPost({
      title: "Titre",
      message: "Message",
      attachmentKey: "temporary/doc.pdf",
      attachmentName: "officiel.png",
    });
    expect(res.status).toBe(400);
  });
});

describe("GET /api/admin/notifications/bulk (historique)", () => {
  it("401 si non admin", async () => {
    deps.getAdminUser.mockResolvedValue(null as never);
    expect((await callGet()).status).toBe(401);
  });

  it("retourne les envois tracés, ignore les autres audits", async () => {
    db.auditFindMany.mockResolvedValue([
      {
        id: "a1",
        timestamp: new Date("2026-12-01T10:00:00Z"),
        user: { name: "Admin", email: "a@x.y" },
        newValue: { type: "ADMIN_BULK_NOTIFICATION", title: "Info", count: 5, emailed: 5, failed: 0, attachmentName: null, targeted: false },
      },
      { id: "a2", timestamp: new Date(), user: null, newValue: { type: "AUTRE" } },
    ] as never);
    const res = await callGet();
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.sends).toHaveLength(1);
    expect(body.sends[0]).toMatchObject({ id: "a1", title: "Info", count: 5, emailed: 5 });
  });
});
