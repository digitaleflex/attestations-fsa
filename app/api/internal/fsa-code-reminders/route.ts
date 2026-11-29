import { NextResponse } from "next/server";
import { verifyCronSecret } from "@/lib/exams/cron-open";
import { runFsaCodeReminders } from "@/lib/accounts/fsa-code-reminders";
import { runEmailVerificationReminders } from "@/lib/accounts/email-verification-reminders";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/internal/fsa-code-reminders[?dryRun=true]
 *
 * Envoie les codes FSA personnels jamais envoyés, puis les rappels dus (2 par
 * semaine, 6 au plus, arrêt à la première connexion avec le code), puis les
 * rappels de confirmation d'e-mail aux comptes jamais confirmés (2 par semaine,
 * 4 au plus).
 *
 * - `Authorization: Bearer $CRON_SECRET` obligatoire (401 sinon, sans effet) ;
 * - idempotent : à appeler tous les jours (cf. scripts/cron-fsa-code-reminders.sh),
 *   l'écart minimal entre deux envois est appliqué côté serveur ;
 * - `dryRun=true` compte les destinataires sans envoyer ni écrire ;
 * - la réponse ne contient QUE des compteurs : aucune adresse, aucun code.
 */
export async function POST(request: Request) {
  if (!verifyCronSecret(request.headers.get("authorization"))) {
    return NextResponse.json({ message: "Non autorisé", code: "UNAUTHORIZED" }, { status: 401 });
  }

  const dryRun = new URL(request.url).searchParams.get("dryRun") === "true";

  try {
    const codes = await runFsaCodeReminders({ dryRun });
    // Comptes jamais confirmés : rappel de vérification de l'adresse e-mail.
    const verification = await runEmailVerificationReminders({ dryRun });
    return NextResponse.json({ ...codes, verification });
  } catch (error) {
    console.error("[FSA CODE CRON] échec de l'envoi des rappels:", error);
    return NextResponse.json({ message: "Erreur serveur", code: "INTERNAL_ERROR" }, { status: 500 });
  }
}

/** La route est mutante : seule la méthode POST est acceptée. */
export async function GET() {
  return NextResponse.json({ message: "Méthode non autorisée", code: "METHOD_NOT_ALLOWED" }, { status: 405 });
}
