import { PrismaClient } from "@prisma/client";
import { onEmailVerified } from "../lib/accounts/on-email-verified";
import { createAuditLog } from "../lib/audit";

const prisma = new PrismaClient();

// Décision admin explicite : marquer l'e-mail comme vérifié (sans clic du
// lien par le titulaire), puis rejouer EXACTEMENT le hook de production
// `onEmailVerified` : code FSA garanti, rattachement des stages, e-mail
// du code envoyé une seule fois. Tout est journalisé (audit).
// Usage: scripts/admin-verify-and-send-code.ts <email> "<motif admin>"
async function main() {
  const email = process.argv[2];
  const reason = process.argv.slice(3).join(" ").trim();
  if (!email || !reason) {
    console.error('Usage: admin-verify-and-send-code.ts <email> "<motif admin>"');
    process.exit(1);
  }

  const admin = await prisma.user.findFirst({
    where: { role: { in: ["ADMIN", "admin"] } },
    select: { id: true, email: true },
  });

  const user = await prisma.user.findUnique({
    where: { email },
    select: {
      id: true, name: true, email: true, role: true,
      emailVerified: true, fsaCode: true, fsaCodeSentAt: true,
    },
  });
  if (!user) throw new Error(`Compte introuvable: ${email}`);
  if (user.role?.toLowerCase() === "admin") throw new Error("Refus : compte admin.");

  const now = new Date();
  if (!user.emailVerified) {
    await prisma.user.update({
      where: { id: user.id },
      data: { emailVerified: now },
    });
    console.log(`✅ E-mail vérifié par décision admin (${reason})`);
  } else {
    console.log("ℹ️ E-mail déjà vérifié — pas de réécriture.");
  }

  await onEmailVerified(user.id, now);

  const after = await prisma.user.findUnique({
    where: { id: user.id },
    select: { emailVerified: true, fsaCode: true, fsaCodeSentAt: true },
  });
  console.log(`État final: vérifié=${Boolean(after?.emailVerified)} code=${after?.fsaCode ?? "AUCUN"} envoyé=${Boolean(after?.fsaCodeSentAt)}`);

  await createAuditLog({
    userId: admin?.id ?? user.id,
    action: "USER_MANAGEMENT",
    resource: "User",
    resourceId: user.id,
    newValue: {
      type: "ADMIN_FORCE_EMAIL_VERIFIED_AND_CODE_SENT",
      targetEmail: email,
      reason,
      fsaCodeSent: Boolean(after?.fsaCodeSentAt),
    },
    ipAddress: "admin-cli",
  });
  console.log("✅ Audit journalisé.");
}

main()
  .catch((e) => {
    console.error("Erreur:", e.message ?? e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
