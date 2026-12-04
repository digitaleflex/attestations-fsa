/**
 * Résolveur serveur UNIQUE de l'accès aux documents probants.
 *
 * Toutes les surfaces (liste d'attestations, dashboard, fiche attestation,
 * fiche résultat, relevé PDF) doivent appeler cette fonction : c'est le seul
 * moyen d'éviter les divergences de verrouillage qui permettaient de contourner
 * la délibération en changeant d'endpoint.
 */
import { isCorrected } from "@/lib/exams/scoring";
import { isGradesVisible } from "@/lib/exams/grades-visibility";
import {
  evaluateDocumentAccess,
  type DocumentAccess,
} from "@/lib/documents/unlock";

export interface AccessAttestation {
  id: string;
  sessionId?: string | null;
  formationId?: string | null;
  status: string;
  userId?: string | null;
}

export interface AccessSession {
  id: string;
  status: string;
  exam?: {
    showResults?: boolean | null;
    type?: string | null;
    formationId?: string | null;
  } | null;
}

export interface DocumentAccessContext {
  attestation: AccessAttestation | null;
  /** Session RÉELLE de l'attestation (jamais une session « de la formation »). */
  session: AccessSession | null;
  identityStatus?: string | null;
}

export interface ResolvedDocumentAccess extends DocumentAccess {
  /** Copie corrigée ET notes effectivement visibles au candidat. */
  resultsPublished: boolean;
  sessionId: string | null;
}

/**
 * `session` doit être résolue par `attestation.sessionId`. Les attestations
 * historiques sans session (documents de formation créés à la main) gardent
 * `resultsPublished = true` : il n'y a pas de délibération d'examen à attendre,
 * mais l'identité reste exigée.
 */
export function resolveDocumentAccess(
  context: DocumentAccessContext,
): ResolvedDocumentAccess {
  const session = context.session;
  const corrected = session ? isCorrected(session.status) : true;
  const gradesVisible = session
    ? isGradesVisible(session.status, session.exam?.showResults)
    : true;
  const resultsPublished = corrected && gradesVisible;

  const access = evaluateDocumentAccess({
    identityStatus: context.identityStatus,
    resultsPublished,
    attestationStatus: context.attestation?.status ?? null,
  });

  return {
    ...access,
    resultsPublished,
    sessionId: session?.id ?? context.attestation?.sessionId ?? null,
  };
}
