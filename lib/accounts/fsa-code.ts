import { customAlphabet } from "nanoid";
import { prisma } from "@/lib/prisma";
import { isFsaCode } from "@/lib/attestations/code-guard";

/**
 * Code FSA PERSONNEL d'un candidat.
 *
 * Même forme que le code d'attestation (`FSA-AAAA-Mmm-NNNNN-xxxxx`, motif
 * officiel de `lib/attestations/code-guard.ts`), mais :
 *  - numéroté par une séquence DÉDIÉE (`user_fsa_code_seq`) : la numérotation
 *    des attestations reste continue ;
 *  - rangé dans `User.fsaCode`, jamais dans `Attestation.code` : ce n'est pas
 *    un document, et le vérificateur public ne le reconnaît pas.
 *
 * Une collision de chaîne avec un code d'attestation (même numéro, même mois,
 * même suffixe) est improbable (~1/1 000 000) mais vérifiée : la connexion par
 * code interroge les deux espaces et ne doit jamais hésiter.
 */
const suffix = customAlphabet("1234567890abcdef", 5);

const MAX_ATTEMPTS = 5;

/**
 * Forme publique d'un code personnel : la queue suffit à le reconnaître,
 * sans exposer la séquence ni le préfixe. Pure : aucun accès base.
 */
export function maskUserFsaCode(code: string | null | undefined): string | null {
  if (!code) return null;
  return `•••••${code.slice(-5)}`;
}

/** Construit la chaîne du code. Pure : aucun accès base. */
export function formatUserFsaCode(sequence: number, now: Date, randomSuffix: string): string {
  const year = now.getFullYear();
  const month = `M${String(now.getMonth() + 1).padStart(2, "0")}`;
  return `FSA-${year}-${month}-${String(sequence).padStart(5, "0")}-${randomSuffix}`;
}

async function nextSequence(): Promise<number> {
  const [{ nextval }] = await prisma.$queryRaw<{ nextval: bigint }[]>`
    SELECT nextval('user_fsa_code_seq') AS nextval
  `;
  return Number(nextval);
}

/** Génère un code libre (ni utilisateur, ni attestation). */
export async function generateUserFsaCode(now: Date = new Date()): Promise<string> {
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    const code = formatUserFsaCode(await nextSequence(), now, suffix());
    if (!isFsaCode(code)) {
      // Garde-fou : séquence au-delà de 99 999, le motif officiel n'est plus respecté.
      throw new Error("Séquence de code FSA épuisée : le motif officiel (5 chiffres) n'est plus respecté.");
    }
    const [asAttestation, asUser] = await Promise.all([
      prisma.attestation.findUnique({ where: { code }, select: { id: true } }),
      prisma.user.findUnique({ where: { fsaCode: code }, select: { id: true } }),
    ]);
    if (!asAttestation && !asUser) return code;
  }
  throw new Error("Impossible de générer un code FSA unique.");
}

/**
 * Garantit qu'un utilisateur possède son code. Idempotent : un code déjà
 * attribué n'est jamais remplacé (le code, une fois communiqué, est stable).
 * Renvoie le code, ou `null` si l'utilisateur n'existe pas.
 */
export async function ensureUserFsaCode(userId: string, now: Date = new Date()): Promise<string | null> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { fsaCode: true },
  });
  if (!user) return null;
  if (user.fsaCode) return user.fsaCode;

  const code = await generateUserFsaCode(now);
  // Mise à jour conditionnelle : si deux requêtes concurrentes passent ici,
  // une seule écrit, l'autre relit la valeur gagnante.
  const written = await prisma.user.updateMany({
    where: { id: userId, fsaCode: null },
    data: { fsaCode: code },
  });
  if (written.count === 1) return code;

  const winner = await prisma.user.findUnique({ where: { id: userId }, select: { fsaCode: true } });
  return winner?.fsaCode ?? null;
}
