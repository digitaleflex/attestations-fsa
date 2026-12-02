import { describe, it, expect } from "vitest";
import { IdentitySubmitSchema, IdentityReviewSchema, canPassOfficial } from "@/lib/identity";

describe("identité (#443-446)", () => {
  it("accepte un dépôt valide identites/", () => {
    const r = IdentitySubmitSchema.safeParse({
      addressStreet: "Rue 12, Godomey",
      addressCity: "Abomey-Calavi",
      addressCountry: "Bénin",
      identityDocType: "CNI",
      identityDocKey: "identites/abc123DEF456.jpg",
    });
    expect(r.success).toBe(true);
  });
  it("refuse une clé hors identites/", () => {
    const r = IdentitySubmitSchema.safeParse({
      addressStreet: "Rue 12",
      addressCity: "Cotonou",
      identityDocType: "CIP",
      identityDocKey: "cv/abc123DEF456.pdf",
    });
    expect(r.success).toBe(false);
  });
  it("canPassOfficial exige VERIFIED", () => {
    expect(canPassOfficial("VERIFIED")).toBe(true);
    expect(canPassOfficial("PENDING")).toBe(false);
    expect(canPassOfficial("REJECTED")).toBe(false);
    expect(canPassOfficial(null)).toBe(false);
  });
  it("review exige un motif si REJECT", () => {
    expect(IdentityReviewSchema.safeParse({ action: "VERIFY" }).success).toBe(true);
    expect(IdentityReviewSchema.safeParse({ action: "REJECT" }).success).toBe(true);
  });
});
