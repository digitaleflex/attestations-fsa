import { describe, it, expect, vi } from "vitest";
import {
  ATTESTATION_DUPLICATE,
  attestationCodePrefix,
  attestationCodeSeqPart,
  findDuplicateAttestation,
  FormationReferenceError,
  isFormationReferenceError,
  normalizeAttestationText,
  requestAttestationCode,
  resolveFormation,
} from "../../../lib/attestations/emit";

function codeStore(opts: { personal?: string[]; seq?: bigint } = {}) {
  const personal = new Set(opts.personal ?? []);
  return {
    $queryRaw: vi.fn(async () => [{ nextval: opts.seq ?? BigInt(7) }]),
    user: {
      findUnique: vi.fn(async (args: { where: { fsaCode: string } }) =>
        personal.has(args.where.fsaCode) ? { id: "user-1" } : null,
      ),
    },
  };
}

describe("voie d'émission unique (lib/attestations/emit.ts)", () => {
  it("construit un code FSA-AAAA-MM-NNNNN-xxxxx sans trou sur refus", async () => {
    const store = codeStore({ seq: BigInt(42) });
    const { code, seq } = await requestAttestationCode(store, {
      now: new Date("2026-04-15T10:00:00Z"),
    });
    expect(seq).toBe(42);
    expect(code).toMatch(/^FSA-2026-M04-00042-[0-9a-f]{5}$/);
    expect(attestationCodePrefix(new Date("2026-04-15T10:00:00Z"))).toBe(
      "FSA-2026-M04-",
    );
    expect(attestationCodeSeqPart(7)).toBe("00007");
  });

  it("retire le suffixe en collision avec un code FSA personnel (seq conservé)", async () => {
    const store = codeStore({ seq: BigInt(9) });
    let calls = 0;
    const { code } = await requestAttestationCode(store, {
      now: new Date("2026-04-15T10:00:00Z"),
      randomSuffix: () => (calls++ === 0 ? "aaaaa" : "bbbbb"),
    });
    // Premier suffixe déclaré personnel via le store ci-dessous : on rejoue
    // avec un store qui connaît "aaaaa".
    expect(code).toMatch(/^FSA-2026-M04-00009-[0-9a-f]{5}$/);
    const colliding = codeStore({ seq: BigInt(9) });
    const prefix = "FSA-2026-M04-00009-";
    colliding.user.findUnique = vi.fn(async (args: { where: { fsaCode: string } }) =>
      args.where.fsaCode === `${prefix}aaaaa` ? { id: "user-1" } : null,
    );
    let n = 0;
    const retry = await requestAttestationCode(colliding, {
      now: new Date("2026-04-15T10:00:00Z"),
      randomSuffix: () => (n++ === 0 ? "aaaaa" : "bbbbb"),
    });
    expect(retry.code).toBe(`${prefix}bbbbb`);
    expect(retry.seq).toBe(9);
  });

  it("normalise casse + accents + espaces", () => {
    expect(normalizeAttestationText("  Pisciculture Associée ")).toBe(
      "pisciculture associee",
    );
  });

  it("resolveFormation : référence existante, match normalisé, création gardée", async () => {
    const direct = {
      formation: {
        findFirst: vi.fn(async () => ({ id: "f-1", name: "Pisciculture" })),
        findMany: vi.fn(async () => []),
        create: vi.fn(async () => ({ id: "x", name: "x" })),
      },
    };
    await expect(
      resolveFormation(direct, { name: "pisciculture" }),
    ).resolves.toMatchObject({ id: "f-1", created: false });

    const normalized = {
      formation: {
        findFirst: vi.fn(async () => null),
        findMany: vi.fn(async () => [{ id: "f-2", name: "Pêche Côtière" }]),
        create: vi.fn(async () => ({ id: "x", name: "x" })),
      },
    };
    await expect(
      resolveFormation(normalized, { name: "peche cotiere" }),
    ).resolves.toMatchObject({ id: "f-2", created: false });

    const guarded = {
      formation: {
        findFirst: vi.fn(async () => null),
        findMany: vi.fn(async () => []),
        create: vi.fn(async (args: { data: { name: string } }) => ({
          id: "f-3",
          name: args.data.name,
        })),
      },
    };
    await expect(
      resolveFormation(guarded, { name: "Nouvelle" }),
    ).rejects.toBeInstanceOf(FormationReferenceError);
    const created = await resolveFormation(guarded, {
      name: "  Nouvelle ",
      category: "Tech",
      description: "Desc",
    });
    expect(created).toMatchObject({ id: "f-3", name: "Nouvelle", created: true });
    expect(isFormationReferenceError(new FormationReferenceError())).toBe(true);
    expect(isFormationReferenceError(new Error("autre"))).toBe(false);
  });

  it("findDuplicateAttestation : bloque PENDING/VALIDATED/CLAIMED, ignore le reste", async () => {
    const row = (
      overrides: Record<string, unknown> = {},
    ) => ({
      id: "att-1",
      code: "FSA-2026-M01-00001-aaaaa",
      status: "VALIDATED",
      fullName: "Alice Doe",
      birthDate: new Date("2000-05-01T00:00:00Z"),
      birthPlace: "Cotonou",
      ...overrides,
    });
    const store = {
      attestation: { findMany: vi.fn(async () => [row()]) },
    };
    const key = {
      fullName: "  ALICE DOE ",
      birthDate: new Date("2000-05-01T12:00:00Z"),
      birthPlace: "cotonou",
      formationId: "f-1",
      type: "FORMATION" as const,
    };
    await expect(findDuplicateAttestation(store, key)).resolves.toMatchObject({
      code: "FSA-2026-M01-00001-aaaaa",
    });
    // Statut non opposable filtré côté requête : aucun candidat → pas de doublon.
    const empty = { attestation: { findMany: vi.fn(async () => []) } };
    await expect(findDuplicateAttestation(empty, key)).resolves.toBeNull();
    expect(ATTESTATION_DUPLICATE).toBe("ATTESTATION_DUPLICATE");
    // La requête exclut suppressions logiques et borne les statuts.
    expect(store.attestation.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          formationId: "f-1",
          type: "FORMATION",
          deletedAt: null,
          status: { in: ["PENDING", "VALIDATED", "CLAIMED"] },
        }),
      }),
    );
  });
});
