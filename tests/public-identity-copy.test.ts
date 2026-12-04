import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";

/**
 * Issue #471 — garde-fou de cohérence du discours sur l'identité vérifiée.
 *
 * Règle backend (lib/exams/eligibility.ts, lib/attestations/issue.ts) :
 * une identité vérifiée n'ouvre PAS l'accès à l'épreuve, elle conditionne
 * la délivrance de l'attestation. Les pages publiques, l'espace candidat et
 * l'administration doivent tenir exactement le même discours.
 *
 * Le dépôt n'embarque pas de moteur de rendu React : comme dans
 * `tests/wave3-candidate-ui.test.ts`, les invariants de contenu sont donc
 * vérifiés par lecture de source. Le scan récursif de `app/(public)` couvre
 * aussi les pages ajoutées plus tard.
 */

const ROOT = process.cwd();

function read(relativePath: string): string {
  return fs.readFileSync(path.join(ROOT, relativePath), "utf8");
}

function sourcesUnder(directory: string): string[] {
  return fs.readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(directory, entry.name);
    if (entry.isDirectory()) return sourcesUnder(full);
    if (entry.isFile() && /\.(ts|tsx)$/.test(entry.name)) return [full];
    return [];
  });
}

/** Apostrophes typographiques/entities ramenées à `'` et espaces aplatis. */
function normalize(source: string): string {
  return source
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/&apos;|&#39;/g, "'")
    .replace(/\s+/g, " ");
}

const PUBLIC_SOURCES = sourcesUnder(path.join(ROOT, "app", "(public)"));
const HOME = normalize(read(path.join("app", "(public)", "page.tsx")));
const FAQ = normalize(read(path.join("app", "(public)", "faq", "page.tsx")));
const LEGAL = normalize(
  read(path.join("app", "(public)", "legal", "attestations", "page.tsx")),
);
const ADMIN_IDENTITIES = normalize(
  read(path.join("app", "admin", "identities", "page.tsx")),
);
const IDENTITY_CARD = normalize(
  read(path.join("components", "profile", "IdentityVerificationCard.tsx")),
);

/**
 * Formulations interdites : une identité vérifiée présentée comme condition
 * pour PASSER / accéder à l'épreuve. La simple co-présence des mots
 * « identité » et « épreuve » n'est pas visée (la FAQ parle de l'attestation
 * reçue après l'épreuve) : chaque motif exige un lien explicite de condition.
 * `[^.!?]` empêche de traverser deux phrases distinctes.
 */
const FORBIDDEN_CLAIMS: Array<{ label: string; pattern: RegExp }> = [
  {
    label: "« les examens officiels exigent une identité vérifiée »",
    pattern: /examens?\s+officiels?\s+exigent\s+une\s+identit[ée]\s+v[ée]rifi[ée]e/i,
  },
  {
    label: "« identité vérifiée pour les épreuves officielles »",
    pattern:
      /identit[ée]\s+v[ée]rifi[ée]e\s+pour\s+(?:les\s+|aux\s+)?(?:[ée]preuves?|examens?)\s+officiel/i,
  },
  {
    label: "identité vérifiée requise pour passer / démarrer l'épreuve",
    pattern:
      /(?:identit[ée]\s+v[ée]rifi[ée]e|v[ée]rification\s+(?:d'|de\s+(?:votre\s+|l')?)identit[ée])[^.!?]{0,120}?(?:requis[ée]s?|exig[ée]s?|obligatoire|n[ée]cessaire|impos[ée]s?)[^.!?]{0,120}?(?:passer|acc[ée]der\s+aux|d[ée]marrer|commencer|subir)[^.!?]{0,80}?(?:[ée]preuves?|examens?)/i,
  },
  {
    label: "identité vérifiée requise « pour les épreuves »",
    pattern:
      /(?:identit[ée]\s+v[ée]rifi[ée]e|v[ée]rification\s+(?:d'|de\s+(?:votre\s+|l')?)identit[ée])[^.!?]{0,120}?(?:requis[ée]s?|exig[ée]s?|obligatoire|n[ée]cessaire|impos[ée]s?)[^.!?]{0,60}?(?:les\s+|aux\s+)?(?:[ée]preuves?|examens?)(?:\s+officiel\w*)?/i,
  },
  {
    label: "épreuve qui « exige » une identité vérifiée",
    pattern:
      /(?:passer|acc[ée]der\s+aux|d[ée]marrer|subir)[^.!?]{0,80}?(?:[ée]preuves?|examens?)[^.!?]{0,120}?(?:exigent?|exig[ée]e|requis[ée]s?|requiert|n[ée]cessite|demandent?|impos[ée]e)[^.!?]{0,120}?(?:identit[ée]\s+v[ée]rifi[ée]e|v[ée]rification\s+d'identit[ée])/i,
  },
  {
    label: "vérification imposée « avant de passer » l'épreuve",
    pattern:
      /(?:identit[ée]\s+v[ée]rifi[ée]e|v[ée]rification\s+(?:d'|de\s+(?:votre\s+|l')?)identit[ée])[^.!?]{0,80}?(?:avant\s+de\s+passer|avant\s+l'(?:[ée]preuve|examen)|(?<!pas\s+)pour\s+passer)/i,
  },
];

describe("discours public sur l'identité vérifiée (issue #471)", () => {
  it("scanne réellement toutes les sources publiques", () => {
    expect(PUBLIC_SOURCES.length).toBeGreaterThan(10);
    expect(PUBLIC_SOURCES.some((file) => file.endsWith("page.tsx"))).toBe(true);
  });

  it("aucune page publique ne fait de l'identité vérifiée un prérequis pour passer l'épreuve", () => {
    for (const file of PUBLIC_SOURCES) {
      const text = normalize(fs.readFileSync(file, "utf8"));
      const relative = path.relative(ROOT, file);
      for (const { label, pattern } of FORBIDDEN_CLAIMS) {
        expect(text, `${relative} : ${label}`).not.toMatch(pattern);
      }
    }
  });

  it("la page d'accueil rattache l'identité à la réception de l'attestation", () => {
    // #425 a reformulé la page : « requise » → « demandée » et la carte
    // n'utilise plus le préfixe « avec ». Les deux formulations restent
    // conformes à la règle métier ; on vérifie le sens, pas la ponctuation.
    expect(HOME).toMatch(
      /identit[ée] v[ée]rifi[ée]e est (?:requise|demand[ée]e) pour recevoir l'attestation/i,
    );
    expect(HOME).toMatch(
      /identit[ée] v[ée]rifi[ée]e[^.!?]{0,60}pour recevoir (?:l'attestation|les attestations officielles)/i,
    );
  });

  it("la FAQ et la page légale décrivent la vérification comme condition de délivrance", () => {
    expect(FAQ).toContain(
      "Après la réussite d'un examen officiel et la vérification de votre identité",
    );
    expect(LEGAL).toContain("L'attestation est délivrée après la");
    expect(LEGAL).toContain("vérification de votre identité");
  });
});

describe("cohérence avec les espaces candidat et admin (issue #471)", () => {
  it("la carte d'identité candidat garde le même discours", () => {
    expect(IDENTITY_CARD).toContain(
      "La vérification d'identité est requise pour recevoir vos attestations. Vous pouvez passer vos épreuves sans attendre.",
    );
  });

  it("l'espace admin ne présente pas l'identité comme condition d'accès", () => {
    expect(ADMIN_IDENTITIES).toContain(
      "Une identité vérifiée est requise pour recevoir les attestations, pas pour passer les épreuves officielles.",
    );
  });
});
