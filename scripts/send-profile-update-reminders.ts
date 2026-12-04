/**
 * Rappel aux candidats inscrits à l'épreuve officielle : mettre à jour leur
 * profil et déposer une pièce d'identité avant l'examen.
 *
 * Usage (environnement de PRODUCTION chargé dans le shell) :
 *   set -a; . ./.env.production; set +a
 *   pnpm exec ts-node --project tsconfig.seed.json scripts/send-profile-update-reminders.ts            # dry-run
 *   pnpm exec ts-node --project tsconfig.seed.json scripts/send-profile-update-reminders.ts --send    # envoi réel
 *
 * Seuls les inscrits ACTIFS dont l'identité n'est pas VERIFIED reçoivent le
 * mail. Aucun statut n'est modifié : la vérification reste une décision admin
 * après examen de la pièce déposée.
 */
import "dotenv/config";
import { PrismaClient } from "@prisma/client";

const EXAM_ID = process.env.REMINDER_EXAM_ID ??
  "680f42b6-d37b-45a7-97d9-038dba34a3ef";
const APP_URL = (process.env.NEXT_PUBLIC_APP_URL ?? "").replace(/\/$/, "");
const API_KEY = process.env.RESEND_API_KEY ?? "";
const FROM =
  process.env.EMAIL_FROM?.trim() ||
  `Ferme St André <noreply@${process.env.RESEND_DOMAIN ?? "fermestandre.com"}>`;
const SEND = process.argv.includes("--send");

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function messages(name: string) {
  const subject = "Action requise : mettez à jour votre profil avant l'épreuve du 5 décembre";
  const text = [
    `Bonjour ${name},`,
    "",
    "Vous êtes inscrit à l'épreuve officielle « Épreuve de gestion piscicole (Tilapia) » du samedi 5 décembre 2026 à 15h30.",
    "",
    "Pour recevoir vos résultats, votre relevé de notes et votre attestation, votre identité doit être vérifiée. Cette vérification n'est PAS nécessaire pour passer l'épreuve : vous pouvez composer normalement sans attendre.",
    "",
    "Merci de mettre à jour votre profil dès aujourd'hui :",
    "1. Connectez-vous à votre espace candidat.",
    "2. Ouvrez « Mon profil » puis la section « Vérification de l'identité ».",
    "3. Renseignez votre adresse structurée et téléversez une pièce valide (CNI, CIP ou acte de naissance).",
    "4. Soumettez la demande. L'équipe FSA vérifiera la pièce et vous enverra une notification.",
    "",
    `Accès direct au profil : ${APP_URL}/profile`,
    "",
    "Sans pièce déposée et vérifiée, vos documents resteront verrouillés après l'épreuve.",
    "",
    "L'équipe FSA — Ferme Agro-Piscicole Saint André, Abomey-Calavi (Bénin)",
  ].join("\n");
  const html = `<div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;color:#334155;line-height:1.6">
    <h2 style="color:#0f172a">Bonjour ${escapeHtml(name)},</h2>
    <p>Vous êtes inscrit à l'épreuve officielle <strong>Épreuve de gestion piscicole (Tilapia)</strong> du <strong>samedi 5 décembre 2026 à 15h30</strong>.</p>
    <p>Pour recevoir vos résultats, votre relevé de notes et votre attestation, votre identité doit être vérifiée. Cette vérification <strong>n'est pas nécessaire pour passer l'épreuve</strong> : vous pouvez composer normalement sans attendre.</p>
    <p><strong>Mettez à jour votre profil dès aujourd'hui :</strong></p>
    <ol>
      <li>Connectez-vous à votre espace candidat.</li>
      <li>Ouvrez « Mon profil » puis la section « Vérification de l'identité ».</li>
      <li>Renseignez votre adresse structurée et téléversez une pièce valide (CNI, CIP ou acte de naissance).</li>
      <li>Soumettez la demande : l'équipe FSA vérifiera la pièce et vous enverra une notification.</li>
    </ol>
    <p style="text-align:center;margin:24px 0">
      <a href="${escapeHtml(APP_URL)}/profile" style="display:inline-block;padding:12px 24px;background:#ac0d0c;color:#fff;text-decoration:none;font-weight:bold;border-radius:10px">Mettre à jour mon profil</a>
    </p>
    <p>Sans pièce déposée et vérifiée, vos documents resteront verrouillés après l'épreuve.</p>
    <p>L'équipe FSA — Ferme Agro-Piscicole Saint André, Abomey-Calavi (Bénin)</p>
  </div>`;
  return { subject, text, html };
}

type Target = { email: string; name: string; identityStatus?: string | null };

async function main() {
  if (!APP_URL) throw new Error("NEXT_PUBLIC_APP_URL requis");

  // La base de prod n'est pas exposée à l'hôte : la liste peut être fournie
  // par `docker exec … psql` via REMINDER_TARGETS (JSON). En local, Prisma lit
  // directement la base.
  const injected = process.env.REMINDER_TARGETS;
  if (injected) {
    const targets = JSON.parse(injected) as Target[];
    console.log(
      `${SEND ? "ENVOI" : "DRY-RUN"} — ${targets.length} destinataire(s) (liste injectée)`,
    );
    for (const row of targets) console.log(`  - ${row.email} (${row.identityStatus ?? "inconnu"})`);
    if (!SEND) return;
    if (!API_KEY) throw new Error("RESEND_API_KEY requis pour --send");
    for (const row of targets) {
      const { subject, text, html } = messages(row.name || "Candidat");
      const response = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${API_KEY}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ from: FROM, to: [row.email], subject, text, html }),
      });
      const result = (await response.json()) as { id?: string; message?: string };
      if (!response.ok) {
        console.error(`ÉCHEC ${row.email}: ${result.message ?? response.status}`);
        process.exitCode = 1;
      } else {
        console.log(`OK ${row.email} — ${result.id}`);
      }
    }
    return;
  }

  const prisma = new PrismaClient();
  try {
    const enrollments = await prisma.examEnrollment.findMany({
      where: { examId: EXAM_ID, status: "ACTIVE" },
      select: {
        user: {
          select: { email: true, name: true, identityStatus: true },
        },
      },
      orderBy: { createdAt: "asc" },
    });

    const targets = enrollments.filter(
      (row) => row.user.email && row.user.identityStatus !== "VERIFIED",
    );
    console.log(
      `${SEND ? "ENVOI" : "DRY-RUN"} — ${targets.length} destinataire(s) sur ${enrollments.length} inscrit(s)`,
    );
    for (const row of targets) console.log(`  - ${row.user.email} (${row.user.identityStatus})`);

    if (!SEND) return;
    if (!API_KEY) throw new Error("RESEND_API_KEY requis pour --send");

    for (const row of targets) {
      const name = row.user.name || "Candidat";
      const { subject, text, html } = messages(name);
      const response = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${API_KEY}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ from: FROM, to: [row.user.email], subject, text, html }),
      });
      const result = (await response.json()) as { id?: string; message?: string };
      if (!response.ok) {
        console.error(`ÉCHEC ${row.user.email}: ${result.message ?? response.status}`);
        process.exitCode = 1;
      } else {
        console.log(`OK ${row.user.email} — ${result.id}`);
      }
    }
  } finally {
    await prisma.$disconnect();
  }
}

void main().catch((error) => {
  console.error(error);
  process.exit(1);
});
