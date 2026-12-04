/**
 * Ré-export des fixtures « questions ouvertes → correction manuelle ».
 *
 * Le canonique vit dans `e2e/support/open-manual-fixtures.ts` : la spec
 * Playwright doit rester compilable dans le contexte Docker, où `tests/`
 * est exclu par `.dockerignore` mais `e2e/` est présent (`next build`
 * vérifie les types de tous les fichiers inclus par `tsconfig.json`).
 */
export * from "../../e2e/support/open-manual-fixtures";
