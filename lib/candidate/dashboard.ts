/**
 * Logique PURE du tableau de bord candidat : ce qui doit apparaître en premier
 * et dans quel ordre. Aucun accès réseau ni React.
 */
import { isCorrected } from "@/lib/exams/scoring";
import { attestationStatusLabel, examSessionStatusLabel } from "@/lib/candidate/status-labels";

export type ExamStatus =
  | "AVAILABLE"
  | "IN_PROGRESS"
  | "SUBMITTED"
  | "COMPLETED"
  // Statuts réels conservés : ils ne sont ni resumables ni terminés.
  | "PENDING"
  | "EXPIRED"
  | "ARCHIVED";

export interface ExamEntry {
  id: string;
  submissionId?: string | null;
  examName?: string | null;
  status: ExamStatus | string;
  type?: "OFFICIAL" | "MOCK" | string | null;
  finalScore?: number | null;
  passed?: boolean | null;
  completedAt?: string | null;
  /** Délibération en cours : ni note ni réussite ne sont révélées. */
  resultsHidden?: boolean;
  duration?: string | null;
  questionCount?: number | null;
}

export interface NextExam {
  action: "resume" | "start";
  exam: ExamEntry;
}

const officialFirst = (a: ExamEntry, b: ExamEntry) =>
  (a.type === "OFFICIAL" ? 0 : 1) - (b.type === "OFFICIAL" ? 0 : 1);

/**
 * Une épreuve commencée passe avant tout (on ne laisse pas une copie en plan),
 * puis une épreuve ouverte, l'officielle avant l'entraînement.
 */
export function pickNextExam(exams: readonly ExamEntry[]): NextExam | null {
  const inProgress = exams.filter((e) => e.status === "IN_PROGRESS").sort(officialFirst);
  if (inProgress[0]) return { action: "resume", exam: inProgress[0] };
  const available = exams.filter((e) => e.status === "AVAILABLE").sort(officialFirst);
  if (available[0]) return { action: "start", exam: available[0] };
  return null;
}

/** Prochaine action du tableau de bord (#493) : une seule, priorisée. */
export type NextAction =
  | { kind: "exam"; action: "resume" | "start"; exam: ExamEntry }
  | { kind: "scheduled"; scheduled: ScheduledExam }
  | { kind: "todo"; href: string; label: string; status: string }
  | { kind: "none" };

/**
 * Priorité fixée par le produit, sans nouvelle règle métier :
 * reprendre une épreuve, en commencer une, consulter la session annoncée,
 * effectuer la démarche la plus prioritaire, sinon état calme.
 * N'invente aucun statut : tout vient des sélecteurs existants.
 */
export function selectNextAction(input: {
  next: NextExam | null;
  scheduled: ScheduledExam | null;
  topTodo: { href: string; label: string; status: string } | null;
}): NextAction {
  if (input.next) {
    return { kind: "exam", action: input.next.action, exam: input.next.exam };
  }
  if (input.scheduled) return { kind: "scheduled", scheduled: input.scheduled };
  if (input.topTodo) return { kind: "todo", ...input.topTodo };
  return { kind: "none" };
}

export interface ScheduledExam {
  id: string;
  title?: string | null;
  name?: string | null;
  scheduledAt: string;
}

/** Prochaine session annoncée (la plus proche dans le futur). */
export function pickNextScheduled(scheduled: readonly ScheduledExam[], now: Date = new Date()): ScheduledExam | null {
  const future = scheduled
    .filter((s) => {
      const t = new Date(s.scheduledAt).getTime();
      return Number.isFinite(t) && t > now.getTime();
    })
    .sort((a, b) => new Date(a.scheduledAt).getTime() - new Date(b.scheduledAt).getTime());
  return future[0] ?? null;
}

/** Note sur 20 à partir d'un pourcentage (une décimale) ; null si non noté. */
export function noteOn20(finalScore: number | null | undefined): number | null {
  if (typeof finalScore !== "number" || !Number.isFinite(finalScore)) return null;
  return Math.round((Math.min(100, Math.max(0, finalScore)) / 100) * 200) / 10;
}

/**
 * Transitions métier du parcours candidat — une seule direction :
 * Examen → Résultat → Attestation. Les statuts ci-dessous sont les statuts
 * réels des sessions/attestations ; les alias renvoyés par l'API
 * (`PENDING_REVIEW` → `SUBMITTED`, `GRADED` → `COMPLETED`) sont acceptés aussi.
 *
 * - Examen     : terminé dès qu'une copie a été soumise ; en cours si une
 *               session est ouverte ; disponible si une épreuve est ouverte ;
 *               en attente sinon (session annoncée, PENDING/EXPIRED/ARCHIVED).
 * - Résultat   : terminé uniquement si une session est corrigée (GRADED /
 *               COMPLETED) ET publiée (`resultsHidden !== true`). Une copie en
 *               correction est « en cours », jamais terminée.
 * - Attestation: terminée uniquement si un document est délivré (VALIDATED /
 *               CLAIMED) ET disponible (`isLocked !== true`). PENDING est
 *               « en cours », REJECTED/REVOKED sont « refusée », et une
 *               identité non vérifiée bloque l'étape tant qu'aucun document
 *               n'est disponible.
 *
 * Priorité pour Attestation : disponible > refusée > en cours > bloquée > en
 * attente, pour qu'un refus réel ne soit jamais masqué par une condition
 * d'éligibilité non remplie.
 */
export type JourneyState =
  | "done"
  | "current"
  | "available"
  | "blocked"
  | "rejected"
  | "pending";

/** Signal d'examen : statut réel ou alias d'affichage, et visibilité des notes. */
export interface JourneyExamSignal {
  status: string;
  resultsHidden?: boolean;
}

/** Signal d'attestation : statut métier et verrou de délibération. */
export interface JourneyAttestationSignal {
  status: string;
  isLocked?: boolean;
}

export interface JourneyStep {
  id: "signup" | "code" | "exam" | "result" | "attestation";
  label: string;
  state: JourneyState;
  hint?: string;
  /** Statut métier à l'origine du libellé canonique affiché par le stepper. */
  status?: string;
  /** Document verrouillé : le libellé canonique est lu avec `locked: true`. */
  locked?: boolean;
}

export interface JourneyInput {
  hasAccount: boolean;
  fsaCode: boolean;
  /** E-mail vérifié : distingue l'attente de vérification d'un échec d'attribution. */
  emailVerified?: boolean | null;
  exams: readonly JourneyExamSignal[];
  past: readonly JourneyExamSignal[];
  attestations: readonly JourneyAttestationSignal[];
  identityVerified: boolean;
  nextExamAction: "start" | "resume" | null;
  hasScheduled: boolean;
}

/** Statuts de session prouvant qu'une épreuve a été passée. */
const SUBMITTED_STATUSES = ["SUBMITTED", "PENDING_REVIEW", "GRADED", "COMPLETED"] as const;
/** Statuts de session en attente de correction. */
const AWAITING_CORRECTION_STATUSES = ["SUBMITTED", "PENDING_REVIEW"] as const;
/** Statuts d'une attestation délivrée — encore conditionnée à `isLocked`. */
export const DELIVERED_ATTESTATION_STATUSES = ["VALIDATED", "CLAIMED"] as const;
/** Statuts d'une attestation refusée ou retirée. */
export const REFUSED_ATTESTATION_STATUSES = ["REJECTED", "REVOKED"] as const;

const hasStatus = (status: string | undefined, allowed: readonly string[]): boolean =>
  typeof status === "string" && allowed.includes(status);

/** Une copie soumise prouve que l'étape Examen est franchie. */
export function examSubmitted(exams: readonly JourneyExamSignal[]): boolean {
  return exams.some((e) => hasStatus(e.status, SUBMITTED_STATUSES));
}

/** Une copie soumise est en attente de correction. */
export function examAwaitingCorrection(exams: readonly JourneyExamSignal[]): boolean {
  return exams.some((e) => hasStatus(e.status, AWAITING_CORRECTION_STATUSES));
}

/**
 * Résultat effectivement corrigé ET publié : ni `PENDING_REVIEW`/`SUBMITTED`,
 * ni un résultat corrigé dont les notes restent masquées au candidat.
 */
export function resultPublished(exams: readonly JourneyExamSignal[]): boolean {
  return exams.some((e) => e.resultsHidden !== true && isCorrected(e.status));
}

/** Attestation délivrée ET disponible (non verrouillée). */
export function attestationAvailable(
  attestations: readonly JourneyAttestationSignal[],
): boolean {
  return attestations.some(
    (a) => !a.isLocked && hasStatus(a.status, DELIVERED_ATTESTATION_STATUSES),
  );
}

/** Première attestation refusée/révoquée, s'il y en a une. */
export function refusedAttestation(
  attestations: readonly JourneyAttestationSignal[],
): JourneyAttestationSignal | undefined {
  return attestations.find((a) => hasStatus(a.status, REFUSED_ATTESTATION_STATUSES));
}

/**
 * Part du fil du parcours à remplir. Seules les étapes terminées consécutives
 * depuis la première comptent : un fil plein jusqu'à une étape en attente
 * laisserait croire qu'elle est franchie. Valeur entre 0 et 1.
 */
export function journeyProgress(steps: readonly JourneyStep[]): number {
  let donePrefix = 0;
  for (const step of steps) {
    if (step.state !== "done") break;
    donePrefix += 1;
  }
  if (steps.length <= 1) return 0;
  return Math.max(0, Math.min(1, (donePrefix - 1) / (steps.length - 1)));
}

export function buildJourney(input: JourneyInput): JourneyStep[] {
  // Les deux listes sont fusionnées : l'API fournit `past` (tronqué à 5) mais
  // un appelant peut aussi passer les statuts bruts dans `exams`.
  const sessions = [...input.exams, ...input.past];
  const examTaken = examSubmitted(sessions);
  const correcting = examAwaitingCorrection(sessions);
  const resultDone = resultPublished(sessions);
  const resultHidden = sessions.some(
    (e) => e.resultsHidden === true && isCorrected(e.status),
  );

  const availableAttestation = attestationAvailable(input.attestations);
  const refused = refusedAttestation(input.attestations);
  const lockedAttestation = input.attestations.find(
    (a) => a.isLocked && hasStatus(a.status, DELIVERED_ATTESTATION_STATUSES),
  );
  const pendingAttestation = input.attestations.find((a) => a.status === "PENDING");

  const step = (
    id: JourneyStep["id"],
    label: string,
    state: JourneyState,
    extra: Partial<Pick<JourneyStep, "hint" | "status" | "locked">> = {},
  ): JourneyStep => ({ id, label, state, ...extra });

  const examState: JourneyState = examTaken
    ? "done"
    : input.nextExamAction === "resume"
      ? "current"
      : input.nextExamAction === "start"
        ? "available"
        : "pending";

  const resultState: JourneyState = resultDone
    ? "done"
    : correcting
      ? "current"
      : "pending";

  const attestationStepState: JourneyState = availableAttestation
    ? "done"
    : refused
      ? "rejected"
      : pendingAttestation || lockedAttestation
        ? "current"
        : input.identityVerified
          ? "pending"
          : "blocked";

  return [
    step("signup", "Inscription", input.hasAccount ? "done" : "pending"),
    // Code absent + compte existant : jamais « Disponible ». L'étape reste
    // visible et bloquante avec la prochaine étape explicite (#492) : sans
    // e-mail vérifié le code ne peut pas encore exister, sinon l'attribution
    // a échoué ou est en cours (le rattrapage passe par le backfill).
    step(
      "code",
      "Code FSA",
      input.fsaCode
        ? "done"
        : !input.hasAccount
          ? "pending"
          : "blocked",
      input.fsaCode || !input.hasAccount
        ? {}
        : input.emailVerified === false
          ? { hint: "Vérifiez votre e-mail" }
          : { hint: "Attribution en cours" },
    ),
    step(
      "exam",
      "Examen",
      examState,
      examTaken
        ? {}
        : examState === "current"
          ? { hint: examSessionStatusLabel("IN_PROGRESS").label, status: "IN_PROGRESS" }
          : examState === "available"
            ? { hint: "Ouvert" }
            : input.hasScheduled
              ? { hint: "Session annoncée" }
              : {},
    ),
    step(
      "result",
      "Résultat",
      resultState,
      resultDone
        ? {}
        : correcting
          ? {
              // `SUBMITTED` est l'alias d'affichage de `PENDING_REVIEW` : la
              // table des libellés ne connaît que le statut métier.
              hint: examSessionStatusLabel("PENDING_REVIEW").label,
              status: "PENDING_REVIEW",
            }
          : resultHidden
            ? { hint: "En délibération" }
            : {},
    ),
    step(
      "attestation",
      "Attestation",
      attestationStepState,
      availableAttestation
        ? {}
        : refused
          ? { hint: attestationStatusLabel(refused.status).label, status: refused.status }
          : lockedAttestation
            ? {
                hint: attestationStatusLabel("VALIDATED", { locked: true }).label,
                status: lockedAttestation.status,
                locked: true,
              }
            : pendingAttestation
              ? { hint: attestationStatusLabel("PENDING").label, status: "PENDING" }
              : input.identityVerified
                ? {}
                : { hint: "Identité à vérifier" },
    ),
  ];
}

export type ResultTone = "success" | "danger" | "warning" | "neutral";

/** État d'une attestation, aligné sur la page Mes attestations. */
export function attestationState(
  status: string,
  isLocked = false,
): { label: string; tone: ResultTone; downloadable: boolean } {
  if (status === "VALIDATED" || status === "CLAIMED") {
    return isLocked
      ? { label: "Délibération en cours", tone: "warning", downloadable: false }
      : { label: "Disponible", tone: "success", downloadable: true };
  }
  if (status === "PENDING") return { label: "En validation", tone: "warning", downloadable: false };
  if (status === "REVOKED") return { label: "Révoquée", tone: "danger", downloadable: false };
  if (status === "REJECTED") return { label: "Refusée", tone: "danger", downloadable: false };
  return { label: status, tone: "neutral", downloadable: false };
}

/** État lisible d'une épreuve passée. */
export function resultState(entry: ExamEntry): { label: string; tone: ResultTone } {
  // Réglage existant `showResults=false` : ce n'est pas un échec.
  if (entry.resultsHidden) return { label: "Notes masquées", tone: "neutral" };
  if (entry.status === "COMPLETED") {
    return entry.passed ? { label: "Admis", tone: "success" } : { label: "Non admis", tone: "danger" };
  }
  if (entry.status === "SUBMITTED") return { label: "En correction", tone: "warning" };
  if (entry.status === "IN_PROGRESS") return { label: "En cours", tone: "neutral" };
  return { label: "À passer", tone: "neutral" };
}

/** Épreuves déjà passées (corrigées ou en correction), les plus récentes d'abord. */
export function pastExams(exams: readonly ExamEntry[], limit = 5): ExamEntry[] {
  return exams
    .filter((e) => e.status === "COMPLETED" || e.status === "SUBMITTED")
    .sort((a, b) => new Date(b.completedAt ?? 0).getTime() - new Date(a.completedAt ?? 0).getTime())
    .slice(0, limit);
}

export interface TodoItem {
  key: "identity" | "identity-doc" | "correction-pending" | "check-info" | "announcements";
  label: string;
  detail: string;
  href: string;
  done: boolean;
  /** Pourquoi l'action est nécessaire, formulé depuis les règles existantes. */
  why: string;
  /** Statut réel observé dans les données, jamais un statut inventé. */
  status: string;
  tone: ResultTone;
  /** Effet de l'action sur les examens ou la délivrance des attestations. */
  impact: string;
}

/**
 * Ce que le candidat doit faire, du plus bloquant au moins urgent. La
 * confirmation d'e-mail n'y figure pas : le bandeau global de l'espace
 * candidat s'en charge déjà sur toutes les pages.
 */
export function buildTodo(input: {
  birthDate?: string | null;
  birthPlace?: string | null;
  correctionPending: boolean;
  unreadAnnouncements: number;
  identityStatus?: string | null;
  identityRejectReason?: string | null;
}): TodoItem[] {
  const identityComplete = Boolean(input.birthDate) && Boolean(input.birthPlace?.trim());
  const verified = input.identityStatus === "VERIFIED";
  const rejected = input.identityStatus === "REJECTED";

  const items: TodoItem[] = [
    {
      key: "identity",
      label: "Compléter le profil",
      detail: "Date et lieu de naissance : obligatoires pour délivrer une attestation.",
      why: "Ces données servent à établir l'identité du titulaire sur vos documents officiels.",
      status: identityComplete ? "Complété" : "À compléter",
      tone: identityComplete ? "success" : "warning",
      impact: "Nécessaire pour délivrer une attestation. Les examens restent accessibles.",
      href: "/profile",
      done: identityComplete,
    },
    {
      key: "identity-doc",
      label: "Faire vérifier votre identité",
      detail: rejected
        ? "Pièce refusée : " + (input.identityRejectReason || "pièce illisible") + " — déposez une pièce lisible."
        : "Adresse + CNI/CIP/acte de naissance : vérification sous 48 h, requise pour recevoir vos attestations (les épreuves restent accessibles).",
      why: "L'administration doit contrôler votre pièce avant toute délivrance d'attestation.",
      status: verified ? "Identité vérifiée" : rejected ? "Pièce refusée" : "En attente de vérification",
      tone: verified ? "success" : rejected ? "danger" : "warning",
      impact: "Requise pour recevoir vos attestations. Les examens restent accessibles.",
      href: "/profile",
      done: verified,
    },
  ];
  if (input.correctionPending) {
    items.push({
      key: "correction-pending",
      label: "Suivre ma demande de correction",
      detail: "L'administration traite votre demande. Rien à faire de votre côté.",
      why: "Vous avez demandé la correction d'une donnée d'identité.",
      status: "Demande en cours",
      tone: "warning",
      impact: "La donnée concernée reste inchangée sur vos documents jusqu'à la décision.",
      href: "/profile",
      done: false,
    });
  } else {
    items.push({
      key: "check-info",
      label: "Vérifier les informations officielles",
      detail: "Nom, date et lieu de naissance tels qu'ils figureront sur vos documents.",
      why: "Une erreur sur ces données peut empêcher la délivrance de votre attestation.",
      status: "À vérifier",
      tone: "neutral",
      impact: "Ces informations sont reportées telles quelles sur vos attestations.",
      href: "/profile",
      done: false,
    });
  }
  if (input.unreadAnnouncements > 0) {
    items.push({
      key: "announcements",
      label: input.unreadAnnouncements === 1 ? "1 annonce non lue" : `${input.unreadAnnouncements} annonces non lues`,
      detail: "Messages de l'administration.",
      why: "L'administration vous a adressé un message.",
      status: input.unreadAnnouncements === 1 ? "1 non lue" : `${input.unreadAnnouncements} non lues`,
      tone: "neutral",
      impact: "Aucun effet sur l'accès aux examens ni sur la délivrance des attestations.",
      href: "/notifications",
      done: false,
    });
  }
  // Les points restant à faire d'abord.
  return items.sort((a, b) => Number(a.done) - Number(b.done));
}

/** Navigation principale du candidat (barre d'onglets mobile). */
export const CANDIDATE_TABS = [
  { key: "home", href: "/dashboard", label: "Accueil" },
  { key: "exams", href: "/exams", label: "Épreuves" },
  { key: "results", href: "/results", label: "Résultats" },
  { key: "documents", href: "/attestations", label: "Documents" },
  { key: "profile", href: "/profile", label: "Profil" },
] as const;

export function isTabActive(pathname: string | null | undefined, href: string): boolean {
  if (!pathname) return false;
  return pathname === href || pathname.startsWith(`${href}/`);
}
