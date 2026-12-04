/**
 * Logique PURE du tableau de bord candidat : ce qui doit apparaître en premier
 * et dans quel ordre. Aucun accès réseau ni React.
 */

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
 * Parcours candidat. Les états sont ceux du domaine : terminé (preuve en base),
 * en cours (session/soumission en cours), disponible (action possible maintenant),
 * bloqué (condition métier non remplie) et en attente. Aucun état n'est inventé
 * et aucune étape n'est marquée terminée sans donnée qui la prouve.
 */
export type JourneyState = "done" | "current" | "available" | "blocked" | "pending";

export interface JourneyStep {
  id: "signup" | "code" | "exam" | "result" | "attestation";
  label: string;
  state: JourneyState;
  hint?: string;
}

export interface JourneyInput {
  hasAccount: boolean;
  fsaCode: boolean;
  exams: readonly { status: string }[];
  past: readonly { status: string }[];
  attestations: readonly { status: string }[];
  identityVerified: boolean;
  nextExamAction: "start" | "resume" | null;
  hasScheduled: boolean;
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
  const examTaken = input.exams.some(
    (e) => e.status === "COMPLETED" || e.status === "SUBMITTED",
  );
  const resultDone = input.past.some((e) => e.status === "COMPLETED");
  const resultPending = input.past.some((e) => e.status === "SUBMITTED");
  const attestationDone = input.attestations.some(
    (a) => a.status === "VALIDATED" || a.status === "CLAIMED",
  );
  const attestationPending = input.attestations.some((a) => a.status === "PENDING");

  const step = (
    id: JourneyStep["id"],
    label: string,
    state: JourneyState,
    hint?: string,
  ): JourneyStep => (hint ? { id, label, state, hint } : { id, label, state });

  return [
    step("signup", "Inscription", input.hasAccount ? "done" : "pending"),
    step(
      "code",
      "Code FSA",
      input.fsaCode ? "done" : input.hasAccount ? "available" : "pending",
    ),
    step(
      "exam",
      "Examen",
      examTaken
        ? "done"
        : input.nextExamAction === "resume"
          ? "current"
          : input.nextExamAction === "start"
            ? "available"
            : "pending",
      !examTaken && input.nextExamAction === "resume"
        ? "En cours"
        : !examTaken && input.nextExamAction === "start"
          ? "Ouvert"
          : !examTaken && input.hasScheduled
            ? "Session annoncée"
            : undefined,
    ),
    step(
      "result",
      "Résultat",
      resultDone ? "done" : resultPending ? "current" : "pending",
      !resultDone && resultPending ? "En correction" : undefined,
    ),
    step(
      "attestation",
      "Attestation",
      attestationDone
        ? "done"
        : attestationPending
          ? "current"
          : !input.identityVerified
            ? "blocked"
            : "pending",
      !attestationDone && !attestationPending && !input.identityVerified
        ? "Identité à vérifier"
        : !attestationDone && attestationPending
          ? "En validation"
          : undefined,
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
