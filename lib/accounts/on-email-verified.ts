import { prisma } from "@/lib/prisma";
import { emailService } from "@/lib/email";
import { ensureUserFsaCode } from "@/lib/accounts/fsa-code";

/**
 * À appeler dès qu'une adresse e-mail est confirmée (OTP Better Auth, lien de
 * vérification). Idempotent : appelable plusieurs fois, rien n'est refait.
 *
 *  1. garantit le code FSA personnel ;
 *  2. rattache les demandes de stage déposées sans compte avec CETTE adresse
 *     (la preuve de possession de la boîte e-mail est ce qui autorise le lien) ;
 *  3. envoie le code par e-mail, une seule fois.
 *
 * Les attestations déjà émises ne sont JAMAIS modifiées ici : `userId` fait
 * partie du sceau, le réécrire les ferait déclarer « altérées ».
 *
 * Ne lève jamais : une erreur ici ne doit pas faire échouer une vérification
 * d'e-mail ; les envois manqués sont rattrapés par le cron de rappels.
 */
export async function onEmailVerified(userId: string, now: Date = new Date()): Promise<void> {
  try {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, name: true, email: true, emailVerified: true, role: true, fsaCodeSentAt: true },
    });
    if (!user?.email || !user.emailVerified) return;
    if (user.role?.toLowerCase() === "admin") return;

    const code = await ensureUserFsaCode(user.id, now);

    await prisma.internshipRequest.updateMany({
      where: { userId: null, email: { equals: user.email, mode: "insensitive" } },
      data: { userId: user.id },
    });

    if (!code || user.fsaCodeSentAt) return;
    const claimed = await prisma.user.updateMany({
      where: { id: user.id, fsaCodeSentAt: null },
      data: { fsaCodeSentAt: now },
    });
    if (claimed.count !== 1) return;
    const sent = await emailService.sendFsaCode(user.email, user.name ?? "", code);
    if (!sent.success) {
      await prisma.user.updateMany({ where: { id: user.id, fsaCodeSentAt: now }, data: { fsaCodeSentAt: null } });
    }
  } catch (error) {
    console.error("[ON_EMAIL_VERIFIED] échec (rattrapé par le cron de rappels):", error);
  }
}
