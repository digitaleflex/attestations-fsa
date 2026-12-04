import { describe, it, expect } from "vitest";
import {
  documentLockMessage,
  evaluateDocumentAccess,
  type DocumentAccessInput,
} from "@/lib/documents/unlock";

const base: DocumentAccessInput = {
  identityStatus: "VERIFIED",
  resultsPublished: true,
  attestationStatus: "VALIDATED",
};

describe("déverrouillage des documents probants", () => {
  it("déverrouille relevé et attestation quand identité + notes sont validées", () => {
    const access = evaluateDocumentAccess(base);
    expect(access.identityVerified).toBe(true);
    expect(access.resultsPublished).toBe(true);
    expect(access.transcript).toEqual({ unlocked: true, reason: null });
    expect(access.attestation).toEqual({ unlocked: true, reason: null });
  });

  it("bloque TOUT si l'identité n'est pas vérifiée, même avec des notes publiées", () => {
    for (const status of ["PENDING", "REJECTED", null, undefined]) {
      const access = evaluateDocumentAccess({ ...base, identityStatus: status });
      expect(access.transcript).toEqual({
        unlocked: false,
        reason: "IDENTITY_NOT_VERIFIED",
      });
      expect(access.attestation).toEqual({
        unlocked: false,
        reason: "IDENTITY_NOT_VERIFIED",
      });
    }
  });

  it("bloque TOUT si les notes ne sont pas publiées, même avec une identité vérifiée", () => {
    const access = evaluateDocumentAccess({ ...base, resultsPublished: false });
    expect(access.transcript.reason).toBe("RESULTS_NOT_PUBLISHED");
    expect(access.attestation.reason).toBe("RESULTS_NOT_PUBLISHED");
  });

  it("ne déverrouille l'attestation que si elle est réellement émise", () => {
    for (const status of ["PENDING", "REVOKED", "REJECTED", null]) {
      const access = evaluateDocumentAccess({ ...base, attestationStatus: status });
      expect(access.transcript.unlocked).toBe(true);
      expect(access.attestation).toEqual({
        unlocked: false,
        reason: "ATTESTATION_NOT_READY",
      });
    }
    expect(evaluateDocumentAccess({ ...base, attestationStatus: "CLAIMED" }).attestation.unlocked).toBe(true);
  });

  it("fournit un message candidat stable pour chaque raison", () => {
    expect(documentLockMessage("IDENTITY_NOT_VERIFIED")).toContain("identité");
    expect(documentLockMessage("RESULTS_NOT_PUBLISHED")).toContain("publication");
    expect(documentLockMessage("ATTESTATION_NOT_READY")).toContain("attestation");
    expect(documentLockMessage(null)).toBe("");
  });
});
