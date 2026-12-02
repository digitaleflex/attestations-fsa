/**
 * Voie d'émission UNIQUE des documents probants (anti-doublons).
 *
 * Périmètre :
 * - CERTIFICATION (hub examen `lib/attestations/issue.ts`),
 * - FORMATION / STAGE (création manuelle `POST /api/attestations`,
 *   mutation `PATCH /api/attestations/[id]`).
 * Le relevé / transcript n'a AUCUNE voie d'émission (placeholders UI,
 * décision #94/#275) : aucun conflit possible avec les documents ci-dessus.
 *
 * Centralisé ici :
 * - `requestAttestationCode` : compteur `attestation_code_seq` (atomique,
 *   #316) + garde anti-collision avec les codes FSA personnels
 *   (`code-collision.ts`). Les deux voies partageaient le compteur mais pas
 *   la garde — c'est corrigé : un seul émetteur de codes.
 * - `resolveFormation` : résolution insensible casse/accents (#319) +
 *   création contrôlée (catégorie + description exigées). `PATCH` créait
 *   avec `category: ''` — même règle partout désormais.
 * - `findDuplicateAttestation` : même personne + naissance + lieu +
 *   formation + type, sur les statuts opposables (PENDING/VALIDATED/CLAIMED),
 *   hors suppressions logiques. Un doublon est refusé en 409 sauf
 *   réémission forcée avec motif audité.
 *
 * Ce module ne scelle ni ne stocke de PDF : le sceau (`lib/crypto/seal`) et
 * la preuve (`lib/attestations/pdf.ts`, clé `attestations/{code}/v{n}.pdf`)
 * restent l'apanage des appelants, inchangés.
 */
import { customAlphabet } from "nanoid";
import type { Prisma } from "@prisma/client";
import { pickCodeAvoidingPersonalCodes } from "./code-collision";
import { LIFECYCLE_REASON_MIN_LENGTH } from "./lifecycle";

const CODE_ALPHABET = "1234567890abcdef";
const CODE_SUFFIX_LENGTH = 5;

/** Longueur minimale du motif exigé pour forcer un doublon (alignée cycle de vie). */
export const DUPLICATE_FORCE_REASON_MIN_LENGTH = LIFECYCLE_REASON_MIN_LENGTH;

/** Code d'erreur métier renvoyé quand un doublon bloque l'émission. */
export const ATTESTATION_DUPLICATE = "ATTESTATION_DUPLICATE";

export function attestationCodePrefix(now: Date = new Date()): string {
  return `FSA-${now.getFullYear()}-M${String(now.getMonth() + 1).padStart(2, "0")}-`;
}

export function attestationCodeSeqPart(seq: number | bigint): string {
  return String(Number(seq)).padStart(5, "0");
}

export interface AttestationCodeStore {
  $queryRaw: (
    strings: TemplateStringsArray,
    ...values: unknown[]
  ) => Promise<Array<{ nextval: bigint }>>;
  user: {
    findUnique: (args: {
      where: { fsaCode: string };
      select: { id: true };
    }) => Promise<{ id: string } | null>;
  };
}

/**
 * Émet le prochain code d'attestation : `FSA-AAAA-MM-NNNNN-xxxxx`.
 * Le numéro séquentiel est consommé UNE fois (pas de trou sur refus :
 * appeler après les gardes métier), le suffixe aléatoire est retiré en cas
 * de collision avec un code FSA personnel (la connexion cherche
 * l'attestation d'abord — sans cette garde, un code personnel coïncident
 * deviendrait inutilisable).
 */
export async function requestAttestationCode(
  store: AttestationCodeStore,
  opts: { now?: Date; randomSuffix?: () => string } = {},
): Promise<{ code: string; seq: number }> {
  const now = opts.now ?? new Date();
  const [{ nextval }] = await store.$queryRaw`SELECT nextval('attestation_code_seq') AS nextval`;
  const prefix = `${attestationCodePrefix(now)}${attestationCodeSeqPart(nextval)}-`;
  const randomSuffix =
    opts.randomSuffix ?? customAlphabet(CODE_ALPHABET, CODE_SUFFIX_LENGTH);
  const code = await pickCodeAvoidingPersonalCodes(
    prefix,
    randomSuffix,
    async (candidate) =>
      Boolean(
        await store.user.findUnique({
          where: { fsaCode: candidate },
          select: { id: true },
        }),
      ),
  );
  return { code, seq: Number(nextval) };
}

/** Normalisation casse + accents + espaces (règle #319, commune aux voies). */
export function normalizeAttestationText(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

export class FormationReferenceError extends Error {
  constructor() {
    super(
      "Formation inconnue : catégorie et description requises pour la création.",
    );
    this.name = "FormationReferenceError";
  }
}

export function isFormationReferenceError(
  error: unknown,
): error is FormationReferenceError {
  return error instanceof FormationReferenceError;
}

export interface FormationStore {
  formation: {
    findFirst: (
      args: Prisma.FormationFindFirstArgs,
    ) => Promise<{ id: string; name: string } | null>;
    findMany: (
      args?: Prisma.FormationFindManyArgs,
    ) => Promise<Array<{ id: string; name: string }>>;
    create: (
      args: Prisma.FormationCreateArgs,
    ) => Promise<{ id: string; name: string }>;
  };
}

/**
 * Résout une formation par nom (insensible casse/accents) ou la crée de
 * façon contrôlée. Une formation inconnue sans catégorie + description est
 * refusée — avant, `PATCH` créait avec `category: ''`.
 */
export async function resolveFormation(
  store: FormationStore,
  ref: { name: string; category?: string; description?: string },
): Promise<{ id: string; name: string; created: boolean }> {
  const name = ref.name.trim();
  const normalizedName = normalizeAttestationText(name);
  const existing =
    (await store.formation.findFirst({
      where: { name: { contains: name, mode: "insensitive" } },
    })) ??
    (await store.formation.findMany()).find(
      (f) => normalizeAttestationText(f.name) === normalizedName,
    ) ??
    null;
  if (existing) return { id: existing.id, name: existing.name, created: false };
  if (!ref.category?.trim() || !ref.description?.trim()) {
    throw new FormationReferenceError();
  }
  const created = await store.formation.create({
    data: {
      name,
      category: ref.category.trim(),
      description: ref.description.trim(),
      skills: [],
    },
  });
  return { id: created.id, name: created.name, created: true };
}

/** Statuts opposables : un doublon sur ces statuts bloque une réémission. */
const BLOCKING_STATUSES = ["PENDING", "VALIDATED", "CLAIMED"] as const;

export interface DuplicateAttestationKey {
  fullName: string;
  birthDate: Date;
  birthPlace: string;
  formationId: string;
  type: "FORMATION" | "STAGE" | "CERTIFICATION";
}

export interface AttestationDuplicateStore {
  attestation: {
    findMany: (
      args: Prisma.AttestationFindManyArgs,
    ) => Promise<
      Array<{
        id: string;
        code: string;
        status: string;
        fullName: string;
        birthDate: Date;
        birthPlace: string;
      }>
    >;
  };
}

function sameCalendarDay(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

/**
 * Cherche un document opposable déjà émis pour le même titulaire, même
 * lieu de naissance, même formation et même type. Les lignes supprimées
 * logiquement, révoquées ou rejetées ne bloquent pas : seul un document
 * encore opposable est un doublon.
 */
export async function findDuplicateAttestation(
  store: AttestationDuplicateStore,
  key: DuplicateAttestationKey,
): Promise<{ id: string; code: string; status: string } | null> {
  const candidates = await store.attestation.findMany({
    where: {
      formationId: key.formationId,
      type: key.type,
      status: { in: [...BLOCKING_STATUSES] },
      deletedAt: null,
    },
    select: {
      id: true,
      code: true,
      status: true,
      fullName: true,
      birthDate: true,
      birthPlace: true,
    },
  });
  const name = normalizeAttestationText(key.fullName);
  const place = normalizeAttestationText(key.birthPlace);
  return (
    candidates.find(
      (c) =>
        normalizeAttestationText(c.fullName) === name &&
        sameCalendarDay(new Date(c.birthDate), key.birthDate) &&
        normalizeAttestationText(c.birthPlace) === place,
    ) ?? null
  );
}
