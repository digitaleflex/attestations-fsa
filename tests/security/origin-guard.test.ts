import { describe, it, expect } from "vitest";
import { isAllowedMutationOrigin } from "@/lib/origin-guard";

const PROD_ENV = {
  NODE_ENV: "production",
  NEXT_PUBLIC_APP_URL: "https://fsa.eurin.tech",
  BETTER_AUTH_TRUSTED_ORIGINS: "https://admin.eurin.tech/console,https://*.vercel.app",
};

const DEV_ENV = { NODE_ENV: "test", NEXT_PUBLIC_APP_URL: "http://localhost:3000" };

describe("#11 — contrôle d'origine des mutations d'API", () => {
  it("une requête sans Origin (serveur, cron, test) passe", () => {
    expect(isAllowedMutationOrigin(null, PROD_ENV)).toBe(true);
    expect(isAllowedMutationOrigin("", PROD_ENV)).toBe(true);
  });

  it("en production, seules les origines EXACTES configurées passent", () => {
    expect(isAllowedMutationOrigin("https://fsa.eurin.tech", PROD_ENV)).toBe(true);
    // Le chemin d'une origine configurée ne compte pas dans la comparaison.
    expect(isAllowedMutationOrigin("https://admin.eurin.tech", PROD_ENV)).toBe(true);
    expect(isAllowedMutationOrigin("https://evil.example", PROD_ENV)).toBe(false);
    expect(isAllowedMutationOrigin("https://fsa.eurin.tech.evil.example", PROD_ENV)).toBe(false);
  });

  it("accepte l'hôte servi quand il diffère du domaine configuré (#305)", () => {
    expect(
      isAllowedMutationOrigin("https://autre-domaine.example", PROD_ENV, "autre-domaine.example"),
    ).toBe(true);
    expect(
      isAllowedMutationOrigin("https://evil.example", PROD_ENV, "fsa.eurin.tech"),
    ).toBe(false);
  });

  it("en production, le HTTP en clair et les jokers sont refusés", () => {
    expect(isAllowedMutationOrigin("http://fsa.eurin.tech", PROD_ENV)).toBe(false);
    expect(isAllowedMutationOrigin("https://anything.vercel.app", PROD_ENV)).toBe(false);
    expect(isAllowedMutationOrigin("javascript:alert(1)", PROD_ENV)).toBe(false);
  });

  it("en développement, localhost et 127.0.0.1 sont tolérés sur tous les ports", () => {
    expect(isAllowedMutationOrigin("http://localhost:3100", DEV_ENV)).toBe(true);
    expect(isAllowedMutationOrigin("http://127.0.0.1:3000", DEV_ENV)).toBe(true);
    expect(isAllowedMutationOrigin("https://evil.example", DEV_ENV)).toBe(false);
  });
});
