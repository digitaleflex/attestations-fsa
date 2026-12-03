# Vague 1 — contrat d'implémentation (valeur probante)

**Base :** commit `75eada6` (branche `audit/flux-correction-attestation`), identique au code de `main` `33d6da2` + rapports d'audit. Aucun fichier du travail concurrent sur `main` n'est concerné.

---

## 1. Périmètre retenu

### Inclus
- **F1** — `admin/corrections PATCH` : rescellement + régénération PDF ; déplacement de la mise à jour du statut de réclamation **dans** la transaction (éviter `APPROVED` si la transaction échoue).
- **F2** — `claim` : rescellement pour **toutes** les attestations v2, y compris STAGE (`sessionId: null`), via le point unique.
- **F3** — `issue.ts` : réémission **non destructive** — ne jamais écraser `CLAIMED`, `REVOKED` ni une ligne `deletedAt != null`.
- **F4** — `deletedAt: null` sur la recherche de réémission et sur `/api/verifier/pdf`.
- **F6** — écritures conditionnelles (`updateMany`) sur `claim`, `admin/corrections` et `PATCH /api/attestations/[id]`, pour ne pas écraser une révocation concurrente.
- **F7** — PDF : remplacer le « Sceau v2 » SHA-256 non vérifiable par une valeur dérivée de `sealHash`, ajouter l'autorité émettrice, corriger « Emettu le », étiqueter le filigrane comme identifiant visuel.

### Explicitement exclus (décision métier D2)
- **F5** — rétrogradation : `lib/attestations/lifecycle.ts` et `app/api/admin/attestations/[id]/actions/route.ts` **ne changent pas de sémantique de sceau**. Le commentaire existant (« le sceau n'est pas réécrit pour préserver la vérification d'un document authentique ») est un choix assumé. Seules la **transactionnalité** et la garde `deletedAt` peuvent être ajoutées ; l'ordre de priorité étant le scellement, on évite ici tout changement de comportement observable.
- **F8 partiel** — `withImmutableCode` reste testé comme module ; la protection est assurée par le filtrage des champs immuables dans `applyProofMutation`.
- D3/D4 (`showResults` public), D1 (révocation définitive), D5 (relevé) : Vague 2/3, hors périmètre.

Règles métier inchangées : conditions d'émission, seuils, durées, éligibilité, statuts publics.

---

## 2. Contrat unique — `lib/attestations/proof-mutation.ts`

```ts
import type { Prisma } from "@prisma/client";

export const PROOF_IMMUTABLE_FIELDS = [
  "code", "sealHash", "sealedAt", "sealVersion",
  "pdfKey", "pdfHash", "pdfVersion", "pdfGeneratedAt",
] as const;

export class ProofMutationError extends Error {
  constructor(
    message: string,
    readonly code:
      | "IMMUTABLE_FIELD"
      | "NOT_FOUND"
      | "SEAL_UNAVAILABLE"
      | "CONCURRENT_MUTATION",
  ) { super(message); this.name = "ProofMutationError"; }
}

export type ProofMutationInput = {
  /** Identifiant de l'attestation (cuid interne, jamais le code). */
  attestationId: string;
  /** Uniquement des champs métier ; les champs de preuve sont refusés. */
  patch: Record<string, unknown>;
  /**
   * Régénérer le PDF. Par défaut : vrai si le statut résultant est
   * VALIDATED/CLAIMED et qu'un PDF existe déjà ou que le type est CERTIFICATION.
   * Un PDF est toujours régénéré quand son contenu scellé change.
   */
  regeneratePdf?: boolean;
  now?: Date;
};

export type ProofMutationResult = {
  id: string;
  resealed: boolean;
  pdfRegenerated: boolean;
  sealHash: string;
  pdfKey: string | null;
  pdfVersion: number | null;
  status: string;
};

export async function applyProofMutation(
  input: ProofMutationInput,
  tx?: Prisma.TransactionClient,
): Promise<ProofMutationResult>;
```

### Comportement obligatoire
1. Refuser (erreur `IMMUTABLE_FIELD`) toute clé de `patch` dans `PROOF_IMMUTABLE_FIELDS` ; n'écrire **aucun** de ces champs depuis l'appelant.
2. Lire la ligne avec `findFirst({ where: { id: attestationId, deletedAt: null }, include: { formation: { select: { name: true } } } })` via `tx ?? prisma`. Absence → `NOT_FOUND`.
3. Construire le payload v2 avec `attestationSealPayload({ ...row, ...patch, sealVersion: 2 })` (`lib/attestations/proof.ts`).
4. Si `regeneratePdf` (défaut ci-dessus) : `generateOfficialPdf(payload, row.pdfVersion, options)` (`lib/attestations/pdf.ts`) → nouveaux `pdfKey/pdfHash/pdfVersion/pdfGeneratedAt`. **Échouer avant toute écriture** si le générateur est indisponible (`OfficialPdfUnavailableError`).
5. `sealCertificate({ ...payload, ...proof })` via `lib/crypto/seal.ts` ; `null` → `SEAL_UNAVAILABLE` (aucune écriture).
6. Écrire avec `updateMany({ where: { id, deletedAt: null, sealHash: row.sealHash }, data: { ...patch, ...proof, sealHash, sealedAt, sealVersion: 2, pdfUrl: null } })` ; `count === 0` → `CONCURRENT_MUTATION`.
7. Retourner le résultat. Ne jamais lever une erreur unrelated ; laisser remonter `ProofMutationError`.

Note : `canonicalizeV2` **n'inclut pas `sealHash`** dans la charge HMAC (`lib/crypto/seal.ts:103-135`) : l'ancien `sealHash` présent dans le payload lu n'affecte donc pas le nouveau calcul. Le `where.sealHash` sert uniquement de garde de concurrence.

---

## 3. Propriété des fichiers

| Worktree / branche | Fichiers exclusifs |
|---|---|
| `proof-integration` / `feat/proof-integrity` | `docs/flux-correction-attestation/**` — intégration, commits, rapports |
| `proof-core` / `feat/proof-core` | `lib/attestations/proof-mutation.ts` (créé), `lib/attestations/issue.ts`, `tests/lib/attestations/proof-mutation.test.ts` (créé) |
| `proof-routes` / `feat/proof-routes` | `app/api/admin/corrections/route.ts`, `app/api/user/attestations/[id]/claim/route.ts`, `app/api/attestations/[id]/route.ts`, `app/api/admin/attestations/[id]/actions/route.ts`, `app/api/verifier/pdf/route.ts` |
| `proof-pdf` / `feat/proof-pdf` | `lib/attestations/pdf-generator/index.ts`, `components/documents/AttestationWatermark.tsx` |
| `proof-tests` / `feat/proof-tests` (après intégration) | `tests/api/admin-corrections.test.ts`, `tests/api/user-attestation-claim.test.ts`, `tests/api/attestation-reseal.test.ts`, `tests/api/verifier-pdf-download.test.ts`, `docs/flux-correction-attestation/04-rapport-vague1.md` |

Aucun agent ne modifie hors de sa liste, ne fait de git add/commit/push, ne touche à `main`, `.env*`, `prisma/**`, `app/api/exams/**`, `lib/exams/**`, `app/(user)/**`, `lib/candidate/dashboard.ts` (travail concurrent).

---

## 4. Détails par flux

### `proof-core`
- `proof-mutation.ts` : contrat §2, sans `"use client"`, TypeScript strict, commentaires en français.
- `issue.ts` (l.177-246) :
  - recherche `findFirst({ where: { sessionId, type: "CERTIFICATION", deletedAt: null } })` ;
  - si `existing.status === "CLAIMED" || "REVOKED"` → **ne rien écrire**, retourner `{ created: false, code: existing.code, error: "Réémission refusée : attestation récupérée ou révoquée." }` (ou `skipped` explicite) ;
  - ne pas réactiver une ligne supprimée ; le `@@unique([sessionId])` interdit de toute façon une nouvelle ligne, donc ne pas tenter de `create` dans ce cas ;
  - la branche `REJECTED` reste inchangée (pas de nouveau PDF) ; la branche réussie continue à régénérer PDF + sceau.
  - Ajouter un test unitaire dans `tests/lib/attestations/proof-mutation.test.ts` : champs immuables refusés, v2 rescellé + PDF régénéré, `updateMany` conditionnel (count 0), absent/deleted → `NOT_FOUND`.

### `proof-routes`
- `admin/corrections/route.ts` :
  - déplacer `reclamation.update({status})` **dans** la transaction, après les écritures utilisateur/attestation ;
  - retirer l'`attestation.update` direct, appeler `applyProofMutation({ attestationId, patch: attUpdateData }, tx)` uniquement si le patch n'est pas vide ;
  - la notification `APPROVED` ne doit être envoyée qu'après succès de la transaction ;
  - mapper `ProofMutationError` vers 409 (`CONCURRENT_MUTATION`), 503 (`SEAL_UNAVAILABLE`), 404 (`NOT_FOUND`), 400 (`IMMUTABLE_FIELD`).
- `claim/route.ts` :
  - conserver auth, rate-limit et vérification `userId` ;
  - ne resceller que si `attestation.status === "VALIDATED"` ;
  - appeler `applyProofMutation` pour **toute** attestation `sealVersion === 2` (y compris STAGE), avec `regeneratePdf: false` (pas de PDF à régénérer lors du claim — seul le statut change ; le sceau v2 est recalculé) ;
  - garder le comportement historique v1 sans session (ne pas resceller) ;
  - `updateMany` via `applyProofMutation` tue la race avec `REVOKE`.
- `PATCH /api/attestations/[id]/route.ts` : garder la logique existante de rescellement/PDF (déjà correcte), ajouter `deletedAt: null` au `findUnique` et remplacer le `update` final par un `updateMany` conditionnel sur `(id, deletedAt: null, sealHash: oldAttestation.sealHash)` avec gestion `count===0` → 409. **Ne pas refactorer** vers `applyProofMutation` (risque de régression sur les 12 tests existants).
- `actions/route.ts` : envelopper « archiver la session » + « mettre à jour l'attestation » + audit dans `$transaction` ; ajouter `deletedAt: null` aux lectures ; **ne pas changer** la sémantique de sceau de `RETROGRADE`/`REVOKE`.
- `verifier/pdf/route.ts` : `where: { code: {...}, deletedAt: null }`.

### `proof-pdf`
- `lib/attestations/pdf-generator/index.ts` :
  - la ligne « Sceau v2 » doit afficher une valeur **dérivée de `sealHash`** (ex. `sealHash.slice(0, 16)` ou `canonicalSealRef(sealHash)`) et un libellé explicite du type « Référence de sceau (à vérifier en ligne) » ; ne plus présenter un SHA-256 local comme preuve ;
  - ajouter la mention de l'autorité émettrice (`issuingCompany` ou « Ferme Agro-Piscicole Saint André » si absent) ;
  - corriger la coquille « Emettu le » → « Émis le » ;
  - conserver le QR `/verifier?code=…` et tous les champs existants ;
  - si des tests source vérifient des chaînes exactes, les signaler au flux tests sans les modifier.
- `AttestationWatermark.tsx` : libeller le hash 32 bits comme « identifiant visuel » et non « anti-forgery / preuve cryptographique ». Ne pas changer l'algorithme.

### `proof-tests` (après intégration)
- Mettre à jour les mocks de `tests/api/admin-corrections.test.ts` (prisma `attestation.findFirst/updateMany`, mock de `@/lib/attestations/proof-mutation`) ; vérifier que le statut de réclamation n'est écrit qu'après succès de la transaction.
- Mettre à jour `tests/api/user-attestation-claim.test.ts` : attestation STAGE v2 → sceau recalculé ; attestation v1 → inchangée.
- Ajouter à `tests/api/verifier-pdf-download.test.ts` : ligne avec `deletedAt` → 404.
- Vérifier `tests/api/attestation-reseal.test.ts` : le cas STAGE `CLAIMED` qui encodait l'absence de rescellement doit désormais exiger un rescellement (le test doit être corrigé, pas le comportement).
- Écrire `docs/flux-correction-attestation/04-rapport-vague1.md` : modifications, commandes, résultats, points reportés (D2, D3, D4).

---

## 5. Vérification attendue

- `npx tsc --noEmit --pretty false` → 0 erreur dans le worktree d'intégration.
- `npx eslint` sur les fichiers modifiés → 0 erreur.
- `npx vitest run` → 187+ fichiers, 0 échec. Les tests existants qui codent l'ancien comportement STAGE doivent être **mis à jour** par le flux tests, pas contournés.
- Aucune nouvelle migration, aucun changement de schéma.
- Aucun déploiement, aucun commit sur `main`.

## 6. Critères d'acceptation

- [ ] Après `admin/corrections PATCH`, `/api/verifier` renvoie `proof.valid: true` et le PDF est régénéré.
- [ ] Un `claim` sur une attestation STAGE v2 rescelle correctement (`proof.valid: true`).
- [ ] Aucune réémission ne réactive une attestation `CLAIMED`/`REVOKED`/supprimée.
- [ ] `/api/verifier/pdf` refuse une ligne soft-deletée.
- [ ] Une révocation concurrente ne peut pas être écrasée par un claim ou une correction.
- [ ] Le PDF n'affiche plus de « Sceau v2 » SHA-256 non vérifiable.
