import { vi, describe, it, expect, beforeEach } from "vitest";

/**
 * Vague 3 — une nouvelle demande de correction notifie les administrateurs.
 *
 * Le contrat exige UN appel à `notifyAllAdmins` par demande créée, avec un
 * titre/message factuel, un lien vers la file concernée et sans identifiant
 * interne. Les deux routes (attestation et profil) sont couvertes, ainsi que
 * les chemins où aucune demande n'est créée (401/400/404) : aucun de ces
 * chemins ne doit notifier.
 */
const db = vi.hoisted(() => ({
  attestationFindUnique: vi.fn(),
  userFindUnique: vi.fn(),
  reclamationCreate: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    attestation: { findUnique: db.attestationFindUnique },
    user: { findUnique: db.userFindUnique },
    reclamation: { create: db.reclamationCreate },
  },
}));

const deps = vi.hoisted(() => ({
  getCurrentUser: vi.fn(),
  notifyAllAdmins: vi.fn(),
}));

vi.mock("@/lib/auth", () => ({ getCurrentUser: deps.getCurrentUser }));
vi.mock("@/lib/notifications", () => ({ notifyAllAdmins: deps.notifyAllAdmins }));

import { POST as postAttestationCorrection } from "../../app/api/user/attestations/[id]/correction/route";
import { POST as postProfileCorrection } from "../../app/api/user/profile/correction/route";
import { makeRequest } from "../helpers/request";

function callAttestation(body: unknown) {
  return postAttestationCorrection(makeRequest(body), {
    params: Promise.resolve({ id: "att-1" }),
  });
}

function callProfile(body: unknown) {
  return postProfileCorrection(makeRequest(body));
}

beforeEach(() => {
  vi.clearAllMocks();
  deps.getCurrentUser.mockResolvedValue({ id: "user-1" } as never);
  deps.notifyAllAdmins.mockResolvedValue([] as never);
  db.attestationFindUnique.mockResolvedValue({
    id: "att-1",
    userId: "user-1",
    fullName: "Alice Dupont",
    birthDate: new Date("2000-01-02T00:00:00.000Z"),
    birthPlace: "Douala",
  } as never);
  db.userFindUnique.mockResolvedValue({
    name: "Alice Martin",
    birthDate: new Date(1990, 0, 1, 12),
    birthPlace: "Douala",
  } as never);
  db.reclamationCreate.mockImplementation(async ({ data }: any) => ({
    id: "rec-1",
    ...data,
  }));
});

describe("POST /api/user/attestations/[id]/correction", () => {
  it("notifie les admins exactement UNE fois quand la demande est créée", async () => {
    const res = await callAttestation({
      field: "fullName",
      newValue: "Alice Martin",
      reason: "changement de nom",
    });
    expect(res.status).toBe(200);
    expect(db.reclamationCreate).toHaveBeenCalledTimes(1);
    expect(deps.notifyAllAdmins).toHaveBeenCalledTimes(1);

    const payload = deps.notifyAllAdmins.mock.calls[0][0] as {
      type: string;
      title: string;
      message: string;
      link: string;
    };
    expect(payload.type).toBe("GENERAL");
    expect(payload.title).toBe("Nouvelle demande de correction d'attestation");
    expect(payload.link).toBe("/admin/corrections");
    expect(payload.message).toContain("correction d'une donnée d'identité");
    // Ni le cuid interne, ni le contenu de la correction, ni donnée personnelle.
    expect(JSON.stringify(payload)).not.toContain("att-1");
    expect(JSON.stringify(payload)).not.toContain("Alice Martin");
  });

  it("ne notifie rien si la demande n'est pas créée", async () => {
    deps.getCurrentUser.mockResolvedValue(null as never);
    expect((await callAttestation({ field: "fullName", newValue: "Bob" })).status).toBe(401);

    deps.getCurrentUser.mockResolvedValue({ id: "user-1" } as never);
    expect((await callAttestation({ field: "fullName" })).status).toBe(400);

    db.attestationFindUnique.mockResolvedValue({
      id: "att-1",
      userId: "user-2",
    } as never);
    expect((await callAttestation({ field: "fullName", newValue: "Bob" })).status).toBe(404);

    expect(db.reclamationCreate).not.toHaveBeenCalled();
    expect(deps.notifyAllAdmins).not.toHaveBeenCalled();
  });
});

describe("POST /api/user/profile/correction", () => {
  it("notifie les admins exactement UNE fois avec le lien vers /admin/attestations", async () => {
    const res = await callProfile({
      field: "fullName",
      newValue: "Alice N. Martin",
    });
    expect(res.status).toBe(200);
    expect(db.reclamationCreate).toHaveBeenCalledTimes(1);
    expect(deps.notifyAllAdmins).toHaveBeenCalledTimes(1);

    const payload = deps.notifyAllAdmins.mock.calls[0][0] as {
      type: string;
      title: string;
      message: string;
      link: string;
    };
    expect(payload.type).toBe("GENERAL");
    expect(payload.title).toBe("Nouvelle demande de correction de profil");
    expect(payload.link).toBe("/admin/attestations");
    expect(payload.message).toContain("profil");
    expect(JSON.stringify(payload)).not.toContain("rec-1");
    expect(JSON.stringify(payload)).not.toContain("Alice N. Martin");
  });

  it("ne notifie rien sur une entrée invalide", async () => {
    expect((await callProfile({ field: "email", newValue: "x@y.fr" })).status).toBe(400);
    expect((await callProfile({ field: "birthDate", newValue: "31/02/1990" })).status).toBe(400);
    expect(db.reclamationCreate).not.toHaveBeenCalled();
    expect(deps.notifyAllAdmins).not.toHaveBeenCalled();
  });
});
