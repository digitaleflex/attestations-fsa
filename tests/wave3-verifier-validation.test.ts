import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { z } from "zod";

/**
 * Vague 3 — validation du code de vérification, client et API.
 *
 * Le dépôt n'embarque pas de rendu React (`@testing-library/react` absent),
 * donc le comportement du formulaire est vérifié par lecture de sa source,
 * puis rejoué avec Zod sur les bornes réellement déclarées dans cette source.
 * L'objectif est qu'un retour à `min(3)/max(64)` — ou à une auto-soumission
 * directe de `?code=` sans validation — fasse échouer le test.
 */
const ROOT = process.cwd();

function read(...segments: string[]): string {
  return fs.readFileSync(path.join(ROOT, ...segments), "utf8");
}

const CLIENT = read("app", "(public)", "verifier", "page.tsx");
const API = read("app", "api", "verifier", "route.ts");

function bounds(source: string, label: string) {
  const min = source.match(/\.min\((\d+)/)?.[1];
  const max = source.match(/\.max\((\d+)/)?.[1];
  expect(min, `${label} : .min(n) introuvable`).toBeDefined();
  expect(max, `${label} : .max(n) introuvable`).toBeDefined();
  return { min: Number(min), max: Number(max) };
}

describe("/verifier — bornes identiques à GET /api/verifier", () => {
  it("le formulaire et l'API déclarent min(5) et max(50)", () => {
    expect(bounds(CLIENT, "formulaire")).toEqual({ min: 5, max: 50 });
    expect(bounds(API, "API")).toEqual({ min: 5, max: 50 });
  });

  it("les messages d'erreur client citent les mêmes bornes", () => {
    expect(CLIENT).toContain("Veuillez entrer au moins 5 caractères");
    expect(CLIENT).toContain('max(50, "Code trop long")');
    expect(API).toContain("au moins 5 caractères");
    // L'ancienne borne client (min 3 / max 64) ne doit plus apparaître.
    expect(CLIENT).not.toMatch(/\.min\(3\)|\.max\(64\)/);
    expect(CLIENT).not.toContain("au moins 3 caractères");
  });

  it("applique réellement ces bornes : 4 refusé, 5 et 50 acceptés, 51 refusé", () => {
    const { min, max } = bounds(CLIENT, "formulaire");
    const schema = z.string().min(min).max(max);
    expect(schema.safeParse("abcd").success).toBe(false);
    expect(schema.safeParse("FSA-1").success).toBe(true);
    expect(schema.safeParse("FSA-2026-M01-00042-f0f9a").success).toBe(true);
    expect(schema.safeParse("a".repeat(max)).success).toBe(true);
    expect(schema.safeParse("a".repeat(max + 1)).success).toBe(false);
  });
});

describe("/verifier — le paramètre ?code= passe par le même schéma", () => {
  it("valide le code de l'URL avant de le poser dans le formulaire et de soumettre", () => {
    expect(CLIENT).toMatch(/const codeParam = searchParams \? searchParams\.get\("code"\) : null/);
    expect(CLIENT).toContain("const parsed = schema.safeParse({ code: codeParam.trim() })");
    expect(CLIENT).toContain("if (!parsed.success) return;");
    expect(CLIENT).toContain('setValue("code", code)');
    expect(CLIENT).toContain("void onSubmit({ code });");

    // L'auto-soumission ne doit jamais précéder la garde : c'était le contournement.
    const guard = CLIENT.indexOf("if (!parsed.success) return;");
    const autoSubmit = CLIENT.indexOf("void onSubmit({ code });");
    expect(guard).toBeGreaterThan(-1);
    expect(autoSubmit).toBeGreaterThan(guard);
    expect(CLIENT).not.toMatch(/onSubmit\(\{ code: codeParam \}\)/);
  });

  it("l'API refuse un code hors bornes avant toute lecture en base", () => {
    expect(API).toContain("const parse = CodeSchema.safeParse(code)");
    expect(API).toMatch(/if \(!parse\.success\)[\s\S]{0,160}status: 400/);
  });
});
