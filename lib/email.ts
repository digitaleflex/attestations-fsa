import { Resend } from "resend";
import { getResendApiKey, requireResendApiKey } from "@/lib/email-health";

// Initialisation paresseuse pour éviter les erreurs lors du build (si la clé API est absente)
let resendInstance: Resend | null = null;

const getResend = () => {
  if (!resendInstance) {
    const apiKey = getResendApiKey();
    if (!apiKey) {
      // Échoue vite en production si la clé manque, reste tolérant hors prod (build/dev).
      requireResendApiKey();
      console.warn(
        "[EMAIL_SERVICE] RESEND_API_KEY is missing. Email sending will fail.",
      );
      // Pendant le build, on peut retourner une instance bidon pour éviter les crashs
      // Mais en production, requireResendApiKey() a déjà levé une erreur ci-dessus.
      resendInstance = new Resend("disabled_key");
    } else {
      resendInstance = new Resend(apiKey);
    }
  }
  return resendInstance;
};

/** Réinitialise le singleton Resend (réservé aux tests). */
export function __resetResendInstanceForTests() {
  resendInstance = null;
}

// Source unique du domaine d'envoi : RESEND_DOMAIN (cf. .env).
// EMAIL_FROM reste prioritaire s'il est défini explicitement, sinon il est
// construit depuis RESEND_DOMAIN (un seul endroit à changer si le domaine évolue).
export const resendDomain = (
  process.env.RESEND_DOMAIN || "hashcode.cloud"
).trim();

const fromEmail =
  process.env.EMAIL_FROM?.trim() || `Ferme St André <admin@${resendDomain}>`;

/**
 * Envoie un email via Resend en vérifiant réellement le résultat.
 * Le SDK Resend 6.x renvoie `{ data, error }` SANS lever d'exception :
 * on transforme donc une erreur en exception pour que les `catch` existants
 * la traitent (log [EMAIL_ERROR] + `{ success: false }`) et pour que le log
 * « ✅ … sent » ne s'affiche qu'en cas de succès réel.
 */
async function sendEmail(payload: {
  to: string | string[];
  subject: string;
  html: string;
  from?: string;
  attachments?: { filename: string; content: Buffer }[];
}) {
  const resend = getResend();
  const { data, error } = await resend.emails.send({
    from: payload.from ?? fromEmail,
    to: payload.to,
    subject: payload.subject,
    html: payload.html,
    ...(payload.attachments?.length ? { attachments: payload.attachments } : {}),
  });
  if (error) {
    const reason =
      (error as { message?: string }).message ?? JSON.stringify(error);
    throw new Error(`Resend send failed: ${reason}`);
  }
  return data;
}

const APP_URL = process.env.NEXT_PUBLIC_APP_URL ?? "";

/** Échappe une valeur saisie par l'utilisateur avant de l'insérer dans un gabarit HTML. */
function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function fsaCodeEmailHtml(opts: { fullName: string; code: string; reminder?: { n: number; max: number } }): string {
  const name = escapeHtml(opts.fullName || "");
  const code = escapeHtml(opts.code);
  const loginUrl = `${APP_URL}/auth`;
  const intro = opts.reminder
    ? `<p>Petit rappel : voici votre <strong>code FSA personnel</strong>. Gardez-le précieusement, il vous permet de retrouver votre dossier.</p>`
    : `<p>Bienvenue à la <strong>Ferme Agro-Piscicole Cité St André</strong> ! Votre compte est confirmé et voici votre <strong>code FSA personnel</strong>.</p>`;
  const footer = opts.reminder
    ? `<p style="font-size: 12px; color: #64748b;">Rappel ${opts.reminder.n} sur ${opts.reminder.max} au maximum. Vous ne recevrez plus de rappel dès votre première connexion avec ce code.</p>`
    : `<p style="font-size: 12px; color: #64748b;">Nous vous le rappellerons deux fois par semaine, au plus 6 fois, jusqu'à votre première connexion avec ce code.</p>`;
  return `
    <div style="font-family: sans-serif; max-width: 600px; margin: 0 auto; border: 1px solid #e2e8f0; border-top: 4px solid #d2100f; border-radius: 8px; overflow: hidden;">
      <div style="background-color: #f8fafc; padding: 24px; text-align: center; border-bottom: 1px solid #e2e8f0;">
        <img src="${APP_URL}/logo-fsa.png" alt="Ferme St André" style="width: 150px;" />
      </div>
      <div style="padding: 32px; color: #334155; line-height: 1.6;">
        <h2 style="color: #0f172a; margin-top: 0;">Bonjour ${name},</h2>
        ${intro}
        <p style="text-align: center; margin: 24px 0;">
          <span style="display: inline-block; padding: 14px 22px; background-color: #f1f5f9; border-radius: 8px; font-family: monospace; font-size: 20px; letter-spacing: 1px; color: #0f172a;">${code}</span>
        </p>
        <p><strong>Comment l'utiliser ?</strong> Sur la page de connexion, saisissez ce code à la place de votre e-mail. Nous vous enverrons un code de vérification à 6 chiffres.</p>
        <p style="text-align: center;"><a href="${loginUrl}" style="display: inline-block; padding: 12px 24px; background-color: #ac0d0c; color: #ffffff; text-decoration: none; border-radius: 8px; font-weight: bold;">Me connecter</a></p>
        <p style="font-size: 13px; color: #64748b;">Ce code est personnel : ne le communiquez à personne. Il ne remplace pas votre mot de passe et ne figure sur aucune attestation.</p>
        ${footer}
      </div>
      <div style="background-color: #f8fafc; padding: 24px; text-align: center; font-size: 12px; color: #94a3b8; border-top: 1px solid #e2e8f0;">
        &copy; ${new Date().getFullYear()} Ferme Agro-Piscicole Cité St André. Abomey-Calavi, Bénin.
      </div>
    </div>`;
}

export const emailService = {
  /**
   * Rappel de confirmation d'adresse e-mail (compte jamais confirmé).
   */
  async sendVerificationReminder(to: string, fullName: string, verifyLink: string, n: number, max: number) {
    try {
      const name = escapeHtml(fullName || "");
      const link = escapeHtml(verifyLink);
      await sendEmail({
        to,
        subject: "Rappel : confirmez votre adresse e-mail - Ferme St André",
        html: `
          <div style="font-family: sans-serif; max-width: 600px; margin: 0 auto; border: 1px solid #e2e8f0; border-top: 4px solid #d2100f; border-radius: 8px; overflow: hidden;">
            <div style="background-color: #f8fafc; padding: 24px; text-align: center; border-bottom: 1px solid #e2e8f0;">
              <img src="${APP_URL}/logo-fsa.png" alt="Ferme St André" style="width: 150px;" />
            </div>
            <div style="padding: 32px; color: #334155; line-height: 1.6;">
              <h2 style="color: #0f172a; margin-top: 0;">Bonjour ${name},</h2>
              <p>Votre compte sur la plateforme de la <strong>Ferme Agro-Piscicole Cité St André</strong> existe, mais votre adresse e-mail n'est pas encore confirmée.</p>
              <p>Confirmez-la en un clic pour accéder à votre espace et recevoir votre <strong>code FSA personnel</strong> :</p>
              <p style="text-align: center; margin: 24px 0;"><a href="${link}" style="display: inline-block; padding: 14px 28px; background-color: #ac0d0c; color: #ffffff; text-decoration: none; font-weight: bold; border-radius: 10px;">Confirmer mon adresse e-mail</a></p>
              <p style="font-size: 13px; color: #64748b;">Ce lien est valable 24 heures. Si le bouton ne fonctionne pas, copiez cette adresse dans votre navigateur :<br />${link}</p>
              <p style="font-size: 12px; color: #64748b;">Rappel ${n} sur ${max} au maximum. Si vous n'êtes pas à l'origine de cette inscription, ignorez ce message : vous n'en recevrez plus après le dernier rappel.</p>
            </div>
            <div style="background-color: #f8fafc; padding: 24px; text-align: center; font-size: 12px; color: #94a3b8; border-top: 1px solid #e2e8f0;">
              &copy; ${new Date().getFullYear()} Ferme Agro-Piscicole Cité St André. Abomey-Calavi, Bénin.
            </div>
          </div>
        `,
      });
      return { success: true };
    } catch (error) {
      console.error("[EMAIL_ERROR] Verification reminder:", error);
      return { success: false, error };
    }
  },

  /**
   * Envoi du code FSA personnel à un nouvel inscrit (e-mail vérifié).
   */
  async sendFsaCode(to: string, fullName: string, code: string) {
    try {
      await sendEmail({
        to,
        subject: "Votre code FSA personnel - Ferme St André",
        html: fsaCodeEmailHtml({ fullName, code }),
      });
      return { success: true };
    } catch (error) {
      console.error("[EMAIL_ERROR] FSA code:", error);
      return { success: false, error };
    }
  },

  /**
   * Rappel du code FSA personnel (2 fois par semaine, plafonné).
   */
  async sendFsaCodeReminder(to: string, fullName: string, code: string, n: number, max: number) {
    try {
      await sendEmail({
        to,
        subject: "Rappel : votre code FSA personnel - Ferme St André",
        html: fsaCodeEmailHtml({ fullName, code, reminder: { n, max } }),
      });
      return { success: true };
    } catch (error) {
      console.error("[EMAIL_ERROR] FSA code reminder:", error);
      return { success: false, error };
    }
  },

  /**
   * Envoi d'une confirmation de demande de stage
   */
  async sendInternshipConfirmation(to: string, fullName: string) {
    try {
      await sendEmail({
        to,
        subject: "Confirmation de votre demande de stage - Ferme St André",
        html: `
          <div style="font-family: sans-serif; max-width: 600px; margin: 0 auto; border: 1px solid #e2e8f0; border-top: 4px solid #10b981; border-radius: 8px; overflow: hidden;">
            <div style="background-color: #f8fafc; padding: 24px; text-align: center; border-bottom: 1px solid #e2e8f0;">
              <img src="${APP_URL}/logo-fsa.png" alt="Ferme St André" style="width: 150px;" />
            </div>
            <div style="padding: 32px; color: #334155; line-height: 1.6;">
              <h2 style="color: #0f172a; margin-top: 0;">Bonjour ${fullName},</h2>
              <p>Nous avons bien reçu votre demande de stage à la <strong>Ferme Agro-Piscicole Cité St André</strong>.</p>
              <p>Toute notre équipe vous remercie de l'intérêt porté à notre établissement. Nous allons examiner votre profil avec la plus grande attention.</p>
              <p>Vous serez recontacté prochainement par nos services pour la suite de votre processus de sélection.</p>
              <div style="margin-top: 32px; padding: 20px; background-color: #f0fdf4; border-radius: 8px;">
                <p style="margin: 0; font-size: 14px; color: #065f46;"><strong>Note :</strong> Ce message est une confirmation de réception automatique. Merci de ne pas y répondre directement.</p>
              </div>
            </div>
            <div style="background-color: #f8fafc; padding: 24px; text-align: center; font-size: 12px; color: #94a3b8; border-top: 1px solid #e2e8f0;">
              &copy; ${new Date().getFullYear()} Ferme Agro-Piscicole Cité St André. Abomey-Calavi, Bénin.
            </div>
          </div>
        `,
      });
      return { success: true };
    } catch (error) {
      console.error("[EMAIL_ERROR] Internship Confirmation:", error);
      return { success: false, error };
    }
  },

  /**
   * Envoi des résultats d'examen au candidat
   */
  async sendExamResults(
    to: string,
    fullName: string,
    examTitle: string,
    score: number,
    isSuccess: boolean,
    examType: "OFFICIAL" | "MOCK" = "OFFICIAL",
    attestationGenerated = false,
  ) {
    try {
      const isMock = examType === "MOCK";

      const statusText = isSuccess
        ? isMock
          ? "OBJECTIF ATTEINT ! Bel entraînement."
          : "ADMIS - FÉLICITATIONS !"
        : isMock
          ? "ENTRAÎNEMENT À POURSUIVRE."
          : "REFUSÉ - SCORE INSUFFISANT.";

      const statusColor = isSuccess ? "#10b981" : "#ef4444";

      const subject = isSuccess
        ? isMock
          ? `🏆 Objectif Atteint : ${examTitle}`
          : `🎓 ADMIS ! Votre attestation est prête - ${examTitle}`
        : isMock
          ? `📝 Score Entraînement : ${examTitle}`
          : `📉 Résultat Examen : REFUSÉ - ${examTitle}`;

      await sendEmail({
        to,
        subject: subject,
        html: `
          <div style="font-family: sans-serif; max-width: 600px; margin: 0 auto; border: 1px solid #e2e8f0; border-top: 4px solid ${statusColor}; border-radius: 8px; overflow: hidden;">
            <div style="background-color: #f8fafc; padding: 24px; text-align: center; border-bottom: 1px solid #e2e8f0;">
              <img src="${APP_URL}/logo-fsa.png" alt="Ferme St André" style="width: 150px;" />
            </div>
            <div style="padding: 32px; color: #334155; line-height: 1.6;">
              <h2 style="color: #0f172a; margin-top: 0;">Bonjour ${fullName},</h2>
              <p>Votre ${isMock ? "auto-évaluation" : "examen"} "<strong>${examTitle}</strong>" a été corrigé.</p>

              <div style="margin: 32px 0; padding: 32px; text-align: center; background-color: #f8fafc; border-radius: 16px; border: 1px solid #e2e8f0;">
                <p style="margin: 0; font-size: 14px; font-weight: bold; color: #94a3b8; text-transform: uppercase; letter-spacing: 1px;">Note Finale</p>
                 <p style="margin: 8px 0; font-size: 48px; font-weight: 900; color: ${statusColor};">
                    ${Math.round(score)} <span style="font-size: 18px; color: #cbd5e1;">/ 100</span>
                 </p>
                 <p style="margin: -10px 0 16px 0; font-size: 16px; color: #94a3b8; font-weight: 600;">
                    Soit <span style="color: ${statusColor};">${(score / 5).toFixed(2)} / 20</span>
                 </p>
                 <p style="margin: 0; font-weight: bold; color: ${statusColor}; text-transform: uppercase;">${statusText}</p>
                 ${isMock ? '<p style="margin: 8px 0 0 0; font-size: 11px; color: #6366f1; font-weight: bold; text-transform: uppercase; letter-spacing: 1px;">Mode Entraînement</p>' : ""}
              </div>

              ${
                isSuccess
                  ? isMock
                    ? `
                    <p>Bravo pour ce score ! Continuez à vous entraîner pour être prêt lors de la session officielle.</p>
                    <div style="text-align: center; margin-top: 32px;">
                      <a href="${APP_URL}/results" style="display: inline-block; padding: 16px 32px; background-color: #6366f1; color: white; text-decoration: none; font-weight: bold; border-radius: 12px;">
                        Voir mes résultats
                      </a>
                    </div>
                    `
                    : attestationGenerated
                    ? `
                    <p>Votre attestation de réussite a été générée automatiquement. Vous pouvez la télécharger dès maintenant depuis votre tableau de bord.</p>
                    <div style="text-align: center; margin-top: 32px;">
                      <a href="${APP_URL}/results" style="display: inline-block; padding: 16px 32px; background-color: #10b981; color: white; text-decoration: none; font-weight: bold; border-radius: 12px; shadow: 0 10px 15px -3px rgba(16, 185, 129, 0.3);">
                        Télécharger mon attestation
                      </a>
                    </div>
                  `
                    : `
                    <p>Votre réussite est enregistrée. L'attestation sera disponible dans votre espace candidat dès que les conditions de délivrance seront réunies.</p>
                    <div style="text-align: center; margin-top: 32px;">
                      <a href="${APP_URL}/results" style="display: inline-block; padding: 16px 32px; background-color: #6366f1; color: white; text-decoration: none; font-weight: bold; border-radius: 12px;">
                        Voir mes résultats
                      </a>
                    </div>
                  `
                  : `
                <p>Le seuil de réussite est fixé à <strong>13/20</strong> (65%). ${isMock ? "Utilisez ce résultat pour identifier vos points d'amélioration et retentez l'entraînement pour atteindre l'excellence." : "Ne vous découragez pas, la persévérance est la clé du succès. Contactez votre formateur pour les modalités de rattrapage."}</p>
                <div style="text-align: center; margin-top: 32px;">
                  <a href="${APP_URL}/${isMock ? "mock-exams" : "exams"}" style="display: inline-block; padding: 16px 32px; background-color: #0f172a; color: white; text-decoration: none; font-weight: bold; border-radius: 12px;">
                    ${isMock ? "Retenter l'entraînement" : "Retour au centre d'examens"}
                  </a>
                </div>
              `
              }
            </div>
            <div style="background-color: #f8fafc; padding: 24px; text-align: center; font-size: 12px; color: #94a3b8; border-top: 1px solid #e2e8f0;">
              &copy; ${new Date().getFullYear()} Ferme Agro-Piscicole Cité St André. Abomey-Calavi, Bénin.
            </div>
          </div>
        `,
      });
      return { success: true };
    } catch (error) {
      console.error("[EMAIL_ERROR] Exam Results:", error);
      return { success: false, error };
    }
  },

  /**
   * Envoi d'un email de vérification d'adresse email
   */
  async sendVerificationEmail(
    to: string,
    fullName: string,
    verifyLink: string,
  ) {
    try {
      await sendEmail({
        to,
        subject: "Vérifiez votre adresse email - Ferme St André",
        html: `
          <div style="font-family: sans-serif; max-width: 600px; margin: 0 auto; border: 1px solid #e2e8f0; border-top: 4px solid #6366f1; border-radius: 8px; overflow: hidden;">
            <div style="background-color: #f8fafc; padding: 24px; text-align: center; border-bottom: 1px solid #e2e8f0;">
              <img src="${APP_URL}/logo-fsa.png" alt="Ferme St André" style="width: 150px;" />
            </div>
            <div style="padding: 32px; color: #334155; line-height: 1.6;">
              <h2 style="color: #0f172a; margin-top: 0;">Bonjour ${fullName},</h2>
              <p>Merci de vous être inscrit sur notre plateforme. Pour finaliser votre inscription et sécuriser votre compte, merci de vérifier votre adresse email.</p>

              <div style="text-align: center; margin: 32px 0;">
                <a href="${verifyLink}" style="display: inline-block; padding: 16px 32px; background-color: #6366f1; color: white; text-decoration: none; font-weight: bold; border-radius: 12px; box-shadow: 0 10px 15px -3px rgba(99, 102, 241, 0.3);">
                  Vérifier mon email
                </a>
              </div>

              <p style="font-size: 14px; color: #64748b;">Ou copiez-collez ce lien dans votre navigateur :</p>
              <p style="background-color: #f1f5f9; padding: 12px; border-radius: 8px; font-size: 12px; color: #475569; word-break: break-all; text-align: center;">
                ${verifyLink}
              </p>

              <div style="margin-top: 32px; padding: 20px; background-color: #fef2f2; border-radius: 8px; border: 1px solid #fee2e2;">
                <p style="margin: 0; font-size: 13px; color: #991b1b;">⏰ <strong>Attention :</strong> Ce lien est valable pendant <strong>24 heures</strong>.</p>
              </div>
            </div>
            <div style="background-color: #f8fafc; padding: 24px; text-align: center; font-size: 12px; color: #94a3b8; border-top: 1px solid #e2e8f0;">
              &copy; ${new Date().getFullYear()} Ferme Agro-Piscicole Cité St André. Abomey-Calavi, Bénin.
            </div>
          </div>
        `,
      });
      return { success: true };
    } catch (error) {
      console.error("[EMAIL_ERROR] Verification Email:", error);
      return { success: false, error };
    }
  },

  /**
   * ⚠️ DEPRECATED - Ancien système par lien de réinitialisation
   * Remplacé par sendPasswordResetOTP() (code OTP à 6 chiffres)
   * Gardé pour compatibilité uniquement, ne plus utiliser.
   */
  async sendPasswordReset(to: string, fullName: string, resetLink: string) {
    try {
      await sendEmail({
        to,
        subject: "Réinitialisation de votre mot de passe - Ferme St André",
        html: `
          <div style="font-family: sans-serif; max-width: 600px; margin: 0 auto; border: 1px solid #e2e8f0; border-top: 4px solid #f59e0b; border-radius: 8px; overflow: hidden;">
            <div style="background-color: #f8fafc; padding: 24px; text-align: center; border-bottom: 1px solid #e2e8f0;">
              <img src="${APP_URL}/logo-fsa.png" alt="Ferme St André" style="width: 150px;" />
            </div>
            <div style="padding: 32px; color: #334155; line-height: 1.6;">
              <h2 style="color: #0f172a; margin-top: 0;">Bonjour ${fullName},</h2>
              <p>Nous avons reçu une demande de réinitialisation de votre mot de passe pour votre compte <strong>Ferme St André</strong>.</p>

              <div style="text-align: center; margin: 32px 0;">
                <a href="${resetLink}" style="display: inline-block; padding: 16px 32px; background-color: #f59e0b; color: white; text-decoration: none; font-weight: bold; border-radius: 12px; box-shadow: 0 10px 15px -3px rgba(245, 158, 11, 0.3);">
                  Réinitialiser mon mot de passe
                </a>
              </div>

              <p style="font-size: 14px; color: #64748b;">Ou copiez-collez ce lien dans votre navigateur :</p>
              <p style="background-color: #f1f5f9; padding: 12px; border-radius: 8px; font-size: 12px; color: #475569; word-break: break-all; text-align: center;">
                ${resetLink}
              </p>

              <div style="margin-top: 32px; padding: 20px; background-color: #fef2f2; border-radius: 8px; border: 1px solid #fee2e2;">
                <p style="margin: 0; font-size: 13px; color: #991b1b;">⚠️ <strong>Important :</strong> Si vous n'avez pas demandé cette réinitialisation, ignorez cet email. Ce lien expire dans <strong>1 heure</strong>.</p>
              </div>
            </div>
            <div style="background-color: #f8fafc; padding: 24px; text-align: center; font-size: 12px; color: #94a3b8; border-top: 1px solid #e2e8f0;">
              &copy; ${new Date().getFullYear()} Ferme Agro-Piscicole Cité St André. Abomey-Calavi, Bénin.
            </div>
          </div>
        `,
      });
      return { success: true };
    } catch (error) {
      console.error("[EMAIL_ERROR] Password Reset:", error);
      return { success: false, error };
    }
  },

  /**
   * Envoi d'un code OTP pour réinitialisation de mot de passe
   */
  async sendPasswordResetOTP(to: string, fullName: string, otp: string) {
    try {
      const year = new Date().getFullYear();
      const resetUrl = `${APP_URL}/reset-password`;
      await sendEmail({
        to,
        // Le code n'est JAMAIS dans le sujet : les sujets apparaissent dans
        // les notifications, les aperçus de messagerie et les journaux SMTP.
        subject: "🔐 Réinitialisation de votre mot de passe - Code de vérification",
        html: `
          <!DOCTYPE html>
          <html>
          <head>
            <meta charset="UTF-8">
            <meta name="viewport" content="width=device-width, initial-scale=1.0">
          </head>
          <body style="margin: 0; padding: 0; background-color: #f0f4f8; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif;">

            <!-- Wrapper -->
            <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color: #f0f4f8; padding: 40px 20px;">
              <tr>
                <td align="center">

                  <!-- Card -->
                  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width: 560px; background-color: #ffffff; border-radius: 20px; overflow: hidden; box-shadow: 0 20px 60px rgba(0,0,0,0.08);">

                    <!-- Header with gradient -->
                    <tr>
                      <td style="background: linear-gradient(135deg, #10b981 0%, #059669 50%, #047857 100%); padding: 40px 32px; text-align: center;">
                        <div style="margin-bottom: 16px;">
                          <img src="${APP_URL}/logo-fsa.png" alt="FSA" style="width: 100px; height: 100px; border-radius: 16px; background: rgba(255,255,255,0.15); padding: 8px;" />
                        </div>
                        <h1 style="margin: 0; font-size: 24px; font-weight: 700; color: #ffffff; letter-spacing: -0.5px;">
                          🔐 Réinitialisation du mot de passe
                        </h1>
                        <p style="margin: 8px 0 0 0; font-size: 14px; color: rgba(255,255,255,0.9);">
                          Ferme Agro-Piscicole Cité St André
                        </p>
                      </td>
                    </tr>

                    <!-- Body -->
                    <tr>
                      <td style="padding: 32px;">
                        <p style="margin: 0 0 24px 0; font-size: 16px; color: #475569; line-height: 1.6;">
                          Bonjour <strong style="color: #0f172a;">${fullName}</strong>,
                        </p>
                        <p style="margin: 0 0 32px 0; font-size: 15px; color: #64748b; line-height: 1.7;">
                          Nous avons reçu une demande de réinitialisation de votre mot de passe. Utilisez le code ci-dessous pour finaliser l'opération :
                        </p>

                        <!-- OTP Box -->
                        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin: 0 0 32px 0;">
                          <tr>
                            <td style="background: linear-gradient(135deg, #ecfdf5 0%, #d1fae5 100%); border-radius: 16px; padding: 32px; text-align: center; border: 2px solid #6ee7b7;">
                              <p style="margin: 0 0 12px 0; font-size: 12px; font-weight: 600; color: #065f46; text-transform: uppercase; letter-spacing: 2px;">
                                Votre code de vérification
                              </p>
                              <p style="margin: 0; font-size: 56px; font-weight: 900; color: #059669; letter-spacing: 12px; font-family: 'Courier New', Courier, monospace; text-shadow: 0 2px 8px rgba(5, 150, 105, 0.2);">
                                ${otp}
                              </p>
                            </td>
                          </tr>
                        </table>

                        <!-- Timer Warning -->
                        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin: 0 0 24px 0;">
                          <tr>
                            <td style="background-color: #fef3c7; border-radius: 12px; padding: 16px 20px; border-left: 4px solid #f59e0b;">
                              <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
                                <tr>
                                  <td style="font-size: 20px; padding-right: 12px;">⏱️</td>
                                  <td>
                                    <p style="margin: 0; font-size: 14px; font-weight: 600; color: #92400e;">
                                      Temps limité : 10 minutes
                                    </p>
                                    <p style="margin: 4px 0 0 0; font-size: 13px; color: #a16207;">
                                      Ce code expirera automatiquement après ce délai pour votre sécurité.
                                    </p>
                                  </td>
                                </tr>
                              </table>
                            </td>
                          </tr>
                        </table>

                        <!-- Security Notice -->
                        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin: 0 0 24px 0;">
                          <tr>
                            <td style="background-color: #f8fafc; border-radius: 12px; padding: 20px; border: 1px solid #e2e8f0;">
                              <p style="margin: 0 0 12px 0; font-size: 14px; font-weight: 600; color: #334155;">
                                🛡️ Conseils de sécurité :
                              </p>
                              <ul style="margin: 0; padding-left: 20px; font-size: 13px; color: #64748b; line-height: 1.8;">
                                <li>Ne partagez <strong style="color: #1e293b;">jamais</strong> ce code avec quiconque</li>
                                <li>Notre équipe ne vous demandera <strong style="color: #1e293b;">jamais</strong> ce code par téléphone ou email</li>
                                <li>Si vous n'avez pas fait cette demande, <strong style="color: #1e293b;">ignorez simplement cet email</strong></li>
                              </ul>
                            </td>
                          </tr>
                        </table>

                        <!-- CTA Button -->
                        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin: 32px 0 0 0;">
                          <tr>
                            <td style="text-align: center;">
                              <a href="${resetUrl}" target="_blank" style="display: inline-block; padding: 16px 40px; background: linear-gradient(135deg, #10b981 0%, #059669 100%); color: #ffffff; text-decoration: none; font-size: 15px; font-weight: 600; border-radius: 12px; box-shadow: 0 4px 12px rgba(16, 185, 129, 0.3);">
                                Accéder à la page de réinitialisation →
                              </a>
                            </td>
                          </tr>
                        </table>

                        <p style="margin: 24px 0 0 0; font-size: 14px; color: #94a3b8; text-align: center;">
                          Cordialement,<br>
                          <strong style="color: #64748b;">L'équipe Ferme St André</strong>
                        </p>
                      </td>
                    </tr>

                    <!-- Divider -->
                    <tr>
                      <td style="padding: 0 32px;">
                        <div style="height: 1px; background-color: #e2e8f0;"></div>
                      </td>
                    </tr>

                    <!-- Footer -->
                    <tr>
                      <td style="padding: 24px 32px; text-align: center;">
                        <p style="margin: 0 0 8px 0; font-size: 12px; color: #94a3b8;">
                          Cet email a été envoyé à <strong style="color: #64748b;">${to}</strong>
                        </p>
                        <p style="margin: 0; font-size: 11px; color: #cbd5e1;">
                          © ${year} Ferme Agro-Piscicole Cité St André • Abomey-Calavi, Bénin
                        </p>
                        <p style="margin: 12px 0 0 0; font-size: 10px; color: #e2e8f0;">
                          Ceci est un message automatique, merci de ne pas y répondre directement.
                        </p>
                      </td>
                    </tr>

                  </table>
                  <!-- End Card -->

                </td>
              </tr>
            </table>
            <!-- End Wrapper -->

          </body>
          </html>
        `,
      });
      // #V0-SEC — le code OTP n'est JAMAIS journalisé en production : un OTP
      // en clair dans les logs = canal de prise de contrôle de compte direct
      // (les logs sont archivés, indexés, lus par des tiers). Pas de
      // masquage partiel non plus : un masque réversible ne protège rien.
      // Le log de succès reste, sans le code — même forme que les envois
      // « FSA Login OTP » et « Magic link » plus bas. Hors production, le code
      // reste lisible (confort de dev, pas besoin d'une boîte mail).
      console.log(`[EMAIL_SERVICE] ✅ OTP code sent to ${to}`);
      if (process.env.NODE_ENV !== "production") {
        console.log(`[EMAIL_SERVICE] 🔑 OTP (dev) pour ${to} : ${otp}`);
      }
      return { success: true };
    } catch (error) {
      console.error("[EMAIL_ERROR] Password Reset OTP:", error);
      return { success: false, error };
    }
  },

  /**
   * Envoi d'un code OTP pour vérification d'email lors de l'inscription
   */
  async sendVerificationOTP(to: string, fullName: string, otp: string) {
    try {
      const year = new Date().getFullYear();
      const verifyUrl = `${APP_URL}/auth?verify=true`;
      await sendEmail({
        to,
        subject: `✅ Vérifiez votre email - Code OTP`,
        html: `
          <!DOCTYPE html>
          <html>
          <head>
            <meta charset="UTF-8">
            <meta name="viewport" content="width=device-width, initial-scale=1.0">
          </head>
          <body style="margin: 0; padding: 0; background-color: #f0f4f8; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif;">

            <!-- Wrapper -->
            <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color: #f0f4f8; padding: 40px 20px;">
              <tr>
                <td align="center">

                  <!-- Card -->
                  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width: 560px; background-color: #ffffff; border-radius: 20px; overflow: hidden; box-shadow: 0 20px 60px rgba(0,0,0,0.08);">

                    <!-- Header with gradient -->
                    <tr>
                      <td style="background: linear-gradient(135deg, #10b981 0%, #059669 50%, #047857 100%); padding: 40px 32px; text-align: center;">
                        <div style="margin-bottom: 16px;">
                          <img src="${APP_URL}/logo-fsa.png" alt="FSA" style="width: 100px; height: 100px; border-radius: 16px; background: rgba(255,255,255,0.15); padding: 8px;" />
                        </div>
                        <h1 style="margin: 0; font-size: 24px; font-weight: 700; color: #ffffff; letter-spacing: -0.5px;">
                          ✅ Vérification d'email
                        </h1>
                        <p style="margin: 8px 0 0 0; font-size: 14px; color: rgba(255,255,255,0.9);">
                          Ferme Agro-Piscicole Cité St André
                        </p>
                      </td>
                    </tr>

                    <!-- Body -->
                    <tr>
                      <td style="padding: 32px;">
                        <p style="margin: 0 0 24px 0; font-size: 16px; color: #475569; line-height: 1.6;">
                          Bonjour <strong style="color: #0f172a;">${fullName}</strong>,
                        </p>
                        <p style="margin: 0 0 32px 0; font-size: 15px; color: #64748b; line-height: 1.7;">
                          Merci de vous être inscrit ! Veuillez vérifier votre adresse email en utilisant le code ci-dessous :
                        </p>

                        <!-- OTP Box -->
                        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin: 0 0 32px 0;">
                          <tr>
                            <td style="background-color: #f0fdf4; border-radius: 16px; padding: 24px; border: 2px solid #bbf7d0; text-align: center;">
                              <p style="margin: 0 0 12px 0; font-size: 13px; font-weight: 600; color: #166534; letter-spacing: 0.5px; text-transform: uppercase;">
                                Votre code de vérification
                              </p>
                              <p style="margin: 0; font-size: 36px; font-weight: 800; color: #15803d; letter-spacing: 8px;">
                                ${otp}
                              </p>
                              <p style="margin: 16px 0 0 0; font-size: 12px; color: #86efac;">
                                ⏱️ Ce code expire dans 10 minutes
                              </p>
                            </td>
                          </tr>
                        </table>

                        <!-- Security Tips -->
                        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin: 0 0 32px 0;">
                          <tr>
                            <td style="background-color: #f8fafc; border-radius: 12px; padding: 20px; border: 1px solid #e2e8f0;">
                              <p style="margin: 0 0 12px 0; font-size: 14px; font-weight: 600; color: #334155;">
                                🛡️ Conseils de sécurité :
                              </p>
                              <ul style="margin: 0; padding-left: 20px; font-size: 13px; color: #64748b; line-height: 1.8;">
                                <li>Ne partagez <strong style="color: #1e293b;">jamais</strong> ce code avec quiconque</li>
                                <li>Notre équipe ne vous demandera <strong style="color: #1e293b;">jamais</strong> ce code par téléphone ou email</li>
                                <li>Si vous n'avez pas demandé ce code, <strong style="color: #1e293b;">ignorez simplement cet email</strong></li>
                              </ul>
                            </td>
                          </tr>
                        </table>

                        <p style="margin: 24px 0 0 0; font-size: 14px; color: #94a3b8; text-align: center;">
                          Cordialement,<br>
                          <strong style="color: #64748b;">L'équipe Ferme St André</strong>
                        </p>
                      </td>
                    </tr>

                    <!-- Divider -->
                    <tr>
                      <td style="padding: 0 32px;">
                        <div style="height: 1px; background-color: #e2e8f0;"></div>
                      </td>
                    </tr>

                    <!-- Footer -->
                    <tr>
                      <td style="padding: 24px 32px; text-align: center;">
                        <p style="margin: 0 0 8px 0; font-size: 12px; color: #94a3b8;">
                          Cet email a été envoyé à <strong style="color: #64748b;">${to}</strong>
                        </p>
                        <p style="margin: 0; font-size: 11px; color: #cbd5e1;">
                          © ${year} Ferme Agro-Piscicole Cité St André • Abomey-Calavi, Bénin
                        </p>
                        <p style="margin: 12px 0 0 0; font-size: 10px; color: #e2e8f0;">
                          Ceci est un message automatique, merci de ne pas y répondre directement.
                        </p>
                      </td>
                    </tr>

                  </table>
                  <!-- End Card -->

                </td>
              </tr>
            </table>
            <!-- End Wrapper -->

          </body>
          </html>
        `,
      });
      // #V0-SEC — même règle que `sendPasswordResetOTP` : jamais d'OTP en
      // clair dans les logs de production (voir le commentaire détaillé
      // là-bas). Succès journalisé sans le code, code visible hors prod.
      console.log(`[EMAIL_SERVICE] ✅ Verification OTP sent to ${to}`);
      if (process.env.NODE_ENV !== "production") {
        console.log(`[EMAIL_SERVICE] 🔑 OTP (dev) pour ${to} : ${otp}`);
      }
      return { success: true };
    } catch (error) {
      console.error("[EMAIL_ERROR] Verification OTP:", error);
      return { success: false, error };
    }
  },

  /**
   * Envoi d'une notification générale personnalisée
   */
  async sendGeneralNotification(
    to: string,
    fullName: string,
    title: string,
    message: string,
    opts?: { attachments?: { filename: string; content: Buffer }[] },
  ) {
    try {
      await sendEmail({
        to,
        subject: `${title} - Ferme St André`,
        attachments: opts?.attachments,
        html: `
          <div style="font-family: sans-serif; max-width: 600px; margin: 0 auto; border: 1px solid #e2e8f0; border-top: 4px solid #ef4444; border-radius: 8px; overflow: hidden;">
            <div style="background-color: #f8fafc; padding: 24px; text-align: center; border-bottom: 1px solid #e2e8f0;">
              <img src="${APP_URL}/logo-fsa.png" alt="Ferme St André" style="width: 150px;" />
            </div>
            <div style="padding: 32px; color: #334155; line-height: 1.6;">
              <h2 style="color: #0f172a; margin-top: 0;">Bonjour ${fullName},</h2>
              <h3 style="color: #ef4444; margin-bottom: 16px;">${title}</h3>
              <p style="white-space: pre-wrap;">${message}</p>
${opts?.attachments?.length ? `              <p style="font-size: 13px; color: #64748b;">📎 Document(s) joint(s) : ${opts.attachments.map((a) => escapeHtml(a.filename)).join(", ")}</p>
` : ""}              <div style="text-align: center; margin-top: 32px;">
                <a href="${APP_URL}/dashboard" style="display: inline-block; padding: 14px 28px; background-color: #0f172a; color: white; text-decoration: none; font-weight: bold; border-radius: 10px;">
                  Accéder à mon tableau de bord
                </a>
              </div>
            </div>
            <div style="background-color: #f8fafc; padding: 24px; text-align: center; font-size: 12px; color: #94a3b8; border-top: 1px solid #e2e8f0;">
              &copy; ${new Date().getFullYear()} Ferme Agro-Piscicole Cité St André. Abomey-Calavi, Bénin.
            </div>
          </div>
        `,
      });
      return { success: true };
    } catch (error) {
      console.error("[EMAIL_ERROR] General Notification:", error);
      return { success: false, error };
    }
  },

  /**
   * Envoi du code 2FA pour l'authentification admin
   */
  async sendTwoFactorOTP(to: string, fullName: string, otp: string) {
    try {
      const year = new Date().getFullYear();
      await sendEmail({
        to,
        subject: `🔐 Code de vérification 2FA - FSA Admin`,
        html: `
          <!DOCTYPE html>
          <html>
          <head>
            <meta charset="UTF-8">
            <meta name="viewport" content="width=device-width, initial-scale=1.0">
          </head>
          <body style="margin: 0; padding: 0; background-color: #fef2f2; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif;">
            <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color: #fef2f2; padding: 40px 20px;">
              <tr>
                <td align="center">
                  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width: 560px; background-color: #ffffff; border-radius: 20px; overflow: hidden; box-shadow: 0 20px 60px rgba(0,0,0,0.08);">
                    <!-- Header -->
                    <tr>
                      <td style="background: linear-gradient(135deg, #dc2626 0%, #b91c1c 50%, #991b1b 100%); padding: 40px 32px; text-align: center;">
                        <div style="margin-bottom: 16px;">
                          <img src="${APP_URL}/logo-fsa.png" alt="FSA" style="width: 100px; height: 100px; border-radius: 16px; background: rgba(255,255,255,0.15); padding: 8px;" />
                        </div>
                        <h1 style="margin: 0; font-size: 24px; font-weight: 700; color: #ffffff; letter-spacing: -0.5px;">
                          🔐 Vérification 2FA Requise
                        </h1>
                        <p style="margin: 8px 0 0 0; font-size: 14px; color: rgba(255,255,255,0.9);">
                          Ferme Agro-Piscicole Cité St André
                        </p>
                      </td>
                    </tr>
                    <!-- Body -->
                    <tr>
                      <td style="padding: 32px;">
                        <p style="margin: 0 0 24px 0; font-size: 16px; color: #475569; line-height: 1.6;">
                          Bonjour <strong style="color: #0f172a;">${fullName}</strong>,
                        </p>
                        <p style="margin: 0 0 32px 0; font-size: 15px; color: #64748b; line-height: 1.7;">
                          Une tentative de connexion à votre compte administrateur a été détectée. Utilisez le code suivant pour compléter la vérification en deux étapes :
                        </p>
                        
                        <!-- OTP Code -->
                        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin: 32px 0;">
                          <tr>
                            <td style="background-color: #fef2f2; border: 2px dashed #dc2626; border-radius: 12px; padding: 24px; text-align: center;">
                              <p style="margin: 0 0 8px 0; font-size: 14px; color: #991b1b; font-weight: 600;">
                                VOTRE CODE 2FA
                              </p>
                              <p style="margin: 0; font-size: 36px; font-weight: 800; color: #dc2626; letter-spacing: 8px; font-family: 'Courier New', monospace;">
                                ${otp}
                              </p>
                              <p style="margin: 8px 0 0 0; font-size: 12px; color: #b91c1c;">
                                Valide pendant <strong>5 minutes</strong>
                              </p>
                            </td>
                          </tr>
                        </table>

                        <!-- Security Warning -->
                        <div style="margin-top: 32px; padding: 20px; background-color: #fef3c7; border-radius: 12px; border-left: 4px solid #f59e0b;">
                          <p style="margin: 0; font-size: 14px; color: #92400e;">
                            <strong>⚠️ Important :</strong> Si vous n'avez pas tenté de vous connecter, ignorez cet email et contactez immédiatement l'administrateur système.
                          </p>
                        </div>

                        <!-- Footer Info -->
                        <div style="margin-top: 32px; padding: 20px; background-color: #f8fafc; border-radius: 12px;">
                          <p style="margin: 0 0 8px 0; font-size: 14px; color: #475569;">
                            <strong>Alternative :</strong> Vous pouvez aussi utiliser votre application d'authentification (Google Authenticator, Authy, etc.) pour générer le code.
                          </p>
                        </div>
                      </td>
                    </tr>
                    <!-- Footer -->
                    <tr>
                      <td style="background-color: #f8fafc; padding: 24px; text-align: center; font-size: 12px; color: #94a3b8; border-top: 1px solid #e2e8f0;">
                        <p style="margin: 0;">&copy; ${year} Ferme Agro-Piscicole Cité St André. Abomey-Calavi, Bénin.</p>
                        <p style="margin: 8px 0 0 0;">Ceci est un message automatique sécurisé. Ne pas répondre.</p>
                      </td>
                    </tr>
                  </table>
                </td>
              </tr>
            </table>
          </body>
          </html>
        `,
      });
      return { success: true };
    } catch (error) {
      console.error("[EMAIL_ERROR] 2FA OTP:", error);
      return { success: false, error };
    }
  },

  /**
   * Envoi d'un code OTP pour connexion via code FSA
   */
  async sendFsaLoginOTP(to: string, fullName: string, otp: string) {
    try {
      const year = new Date().getFullYear();
      await sendEmail({
        to,
        // Idem : jamais l'OTP dans le sujet (aperçus, notifications, logs).
        subject: "🔑 Votre code de connexion - Ferme St André",
        html: `
          <!DOCTYPE html>
          <html>
          <head>
            <meta charset="UTF-8">
            <meta name="viewport" content="width=device-width, initial-scale=1.0">
          </head>
          <body style="margin: 0; padding: 0; background-color: #f0f4f8; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif;">
            <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color: #f0f4f8; padding: 40px 20px;">
              <tr>
                <td align="center">
                  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width: 560px; background-color: #ffffff; border-radius: 20px; overflow: hidden; box-shadow: 0 20px 60px rgba(0,0,0,0.08);">
                    <tr style="background: linear-gradient(135deg, #10b981 0%, #059669 100%); padding: 40px 32px; text-align: center;">
                      <td style="padding: 40px 32px; text-align: center;">
                        <h1 style="margin: 0; font-size: 24px; font-weight: 700; color: #ffffff;">🔑 Connexion au Portail FSA</h1>
                        <p style="margin: 8px 0 0 0; font-size: 14px; color: rgba(255,255,255,0.9);">Ferme Agro-Piscicole Cité St André</p>
                      </td>
                    </tr>
                    <tr>
                      <td style="padding: 32px;">
                        <p style="margin: 0 0 24px 0; font-size: 16px; color: #475569; line-height: 1.6;">
                          Bonjour <strong style="color: #0f172a;">${fullName}</strong>,
                        </p>
                        <p style="margin: 0 0 32px 0; font-size: 15px; color: #64748b; line-height: 1.7;">
                          Vous tentez de vous connecter à votre espace candidat à l'aide de votre Code FSA. Saisissez le code de validation temporaire ci-dessous sur l'écran de connexion :
                        </p>
                        <table role="presentation" width="100%" style="margin: 0 0 32px 0;">
                          <tr>
                            <td style="background-color: #f0fdf4; border-radius: 16px; padding: 24px; border: 2px solid #bbf7d0; text-align: center;">
                              <p style="margin: 0 0 12px 0; font-size: 13px; font-weight: 600; color: #166534; letter-spacing: 0.5px; text-transform: uppercase;">Code d'accès temporaire</p>
                              <p style="margin: 0; font-size: 36px; font-weight: 800; color: #15803d; letter-spacing: 8px;">${otp}</p>
                              <p style="margin: 16px 0 0 0; font-size: 12px; color: #166534; opacity: 0.7;">⏱️ Ce code expire dans 10 minutes</p>
                            </td>
                          </tr>
                        </table>
                        <p style="margin: 0 0 16px 0; font-size: 13px; color: #94a3b8; text-align: center;">Si vous n'avez pas initié cette connexion, vous pouvez ignorer cet email en toute sécurité.</p>
                      </td>
                    </tr>
                    <tr style="background-color: #f8fafc; padding: 24px; text-align: center; font-size: 12px; color: #94a3b8; border-top: 1px solid #e2e8f0;">
                      <td style="padding: 24px; text-align: center; font-size: 11px; color: #94a3b8;">
                        © ${year} Ferme Agro-Piscicole Cité St André • Abomey-Calavi, Bénin
                      </td>
                    </tr>
                  </table>
                </td>
              </tr>
            </table>
          </body>
          </html>
        `,
      });
      console.log(`[EMAIL_SERVICE] ✅ FSA Login OTP sent to ${to}`);
      return { success: true };
    } catch (error) {
      console.error("[EMAIL_ERROR] FSA Login OTP:", error);
      return { success: false, error };
    }
  },


};
