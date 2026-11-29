import { describe, it, expect, vi } from "vitest";
import { MAX_SUFFIX_ATTEMPTS, pickCodeAvoidingPersonalCodes } from "@/lib/attestations/code-collision";
import { isFsaCode } from "@/lib/attestations/code-guard";

const PREFIX = "FSA-2026-M11-00042-";

describe("pickCodeAvoidingPersonalCodes", () => {
  it("renvoie le premier code libre, au format officiel", async () => {
    const code = await pickCodeAvoidingPersonalCodes(PREFIX, () => "abcde", async () => false);
    expect(code).toBe("FSA-2026-M11-00042-abcde");
    expect(isFsaCode(code)).toBe(true);
  });

  it("ne retire QUE le suffixe : le numéro séquentiel d'attestation est conservé (aucun trou)", async () => {
    const taken = new Set(["FSA-2026-M11-00042-aaaaa", "FSA-2026-M11-00042-bbbbb"]);
    const suffixes = ["aaaaa", "bbbbb", "ccccc"];
    const code = await pickCodeAvoidingPersonalCodes(PREFIX, () => suffixes.shift()!, async (c) => taken.has(c));
    expect(code).toBe("FSA-2026-M11-00042-ccccc");
  });

  it("n'appelle la vérification qu'une fois par candidat", async () => {
    const check = vi.fn().mockResolvedValue(false);
    await pickCodeAvoidingPersonalCodes(PREFIX, () => "abcde", check);
    expect(check).toHaveBeenCalledTimes(1);
    expect(check).toHaveBeenCalledWith("FSA-2026-M11-00042-abcde");
  });

  it("abandonne après plusieurs collisions plutôt que d'émettre un code ambigu", async () => {
    const check = vi.fn().mockResolvedValue(true);
    await expect(pickCodeAvoidingPersonalCodes(PREFIX, () => "abcde", check)).rejects.toThrow(/distinct/);
    expect(check).toHaveBeenCalledTimes(MAX_SUFFIX_ATTEMPTS);
  });

  it("propage une erreur de lecture sans émettre de code", async () => {
    await expect(
      pickCodeAvoidingPersonalCodes(PREFIX, () => "abcde", async () => {
        throw new Error("db down");
      }),
    ).rejects.toThrow("db down");
  });
});
