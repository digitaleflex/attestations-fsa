import { describe, it, expect } from "vitest";
import { resolveDocumentAccess } from "@/lib/documents/access";

const attestation = {
  id: "att-1",
  sessionId: "session-1",
  formationId: "formation-1",
  status: "VALIDATED",
};

describe("resolveDocumentAccess — parité entre toutes les surfaces", () => {
  it("verrouille une copie en correction même si showResults=true", () => {
    const access = resolveDocumentAccess({
      attestation,
      session: {
        id: "session-1",
        status: "PENDING_REVIEW",
        exam: { showResults: true, type: "OFFICIAL" },
      },
      identityStatus: "VERIFIED",
    });
    expect(access.resultsPublished).toBe(false);
    expect(access.transcript.reason).toBe("RESULTS_NOT_PUBLISHED");
    expect(access.attestation.reason).toBe("RESULTS_NOT_PUBLISHED");
  });

  it("déverrouille une copie corrigée publiée pour une identité vérifiée", () => {
    const access = resolveDocumentAccess({
      attestation,
      session: {
        id: "session-1",
        status: "GRADED",
        exam: { showResults: true, type: "OFFICIAL" },
      },
      identityStatus: "VERIFIED",
    });
    expect(access.transcript.unlocked).toBe(true);
    expect(access.attestation.unlocked).toBe(true);
    expect(access.sessionId).toBe("session-1");
  });

  it("l'identité non vérifiée verrouille tout, même après publication", () => {
    const access = resolveDocumentAccess({
      attestation,
      session: {
        id: "session-1",
        status: "GRADED",
        exam: { showResults: true, type: "OFFICIAL" },
      },
      identityStatus: "PENDING",
    });
    expect(access.resultsPublished).toBe(true);
    expect(access.attestation.reason).toBe("IDENTITY_NOT_VERIFIED");
    expect(access.transcript.reason).toBe("IDENTITY_NOT_VERIFIED");
  });
});
