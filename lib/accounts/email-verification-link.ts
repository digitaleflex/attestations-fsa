import { randomBytes } from "node:crypto";
import { prisma } from "@/lib/prisma";

/** Durée de validité du lien (identique à /api/user/send-verification). */
export const VERIFICATION_LINK_TTL_MS = 24 * 60 * 60 * 1000;

/**
 * Crée un lien de confirmation d'adresse e-mail pour un compte, au même format
 * que `/api/user/send-verification` (jeton `email_verify:<userId>`, 24 h) : la
 * route `/api/user/verify-email` le traite sans aucune modification.
 * Les anciens jetons de CE compte sont supprimés : un seul lien valide à la fois.
 */
export async function issueEmailVerificationLink(userId: string, now: Date = new Date()): Promise<string> {
  const token = randomBytes(32).toString("hex");
  await prisma.verification.deleteMany({ where: { identifier: `email_verify:${userId}` } });
  await prisma.verification.create({
    data: {
      identifier: `email_verify:${userId}`,
      value: token,
      expiresAt: new Date(now.getTime() + VERIFICATION_LINK_TTL_MS),
    },
  });
  const base = (process.env.NEXT_PUBLIC_APP_URL ?? "").replace(/\/+$/, "");
  return `${base}/api/user/verify-email?token=${token}`;
}
