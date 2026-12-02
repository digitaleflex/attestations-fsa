/**
 * Logique PURE du tableau de bord candidat : ce qui doit apparaître en premier
 * et dans quel ordre. Aucun accès réseau ni React.
 */

export type ExamStatus = "AVAILABLE" | "IN_PROGRESS" | "SUBMITTED" | "COMPLETED";

export interface ExamEntry {
  id: string;
  submissionId?: string | null;
  examName?: string | null;
  status: ExamStatus | string;
  type?: "OFFICIAL" | "MOCK" | string | null;
  finalScore?: number | null;
  passed?: boolean | null;
  completedAt?: string | null;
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

export type ResultTone = "success" | "danger" | "warning" | "neutral";

/** État lisible d'une épreuve passée. */
export function resultState(entry: ExamEntry): { label: string; tone: ResultTone } {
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
  const items: TodoItem[] = [
    {
      key: "identity",
      label: "Compléter votre identité",
      detail: "Date et lieu de naissance : obligatoires pour délivrer une attestation.",
      href: "/profile",
      done: identityComplete,
    },
    {
      key: "identity-doc",
      label: "Faire vérifier votre identité",
      detail: input.identityStatus === "REJECTED" ? ("Pièce refusée : " + (input.identityRejectReason || "pièce illisible") + " — déposez une pièce lisible.") : "Adresse + CNI/CIP/acte de naissance : vérification sous 48h, requise pour recevoir vos attestations (les épreuves restent accessibles).",
      href: "/profile",
      done: input.identityStatus === "VERIFIED",
    },
  ];
  if (input.correctionPending) {
    items.push({
      key: "correction-pending",
      label: "Demande de correction en cours",
      detail: "L'administration traite votre demande. Rien à faire de votre côté.",
      href: "/profile",
      done: false,
    });
  } else {
    items.push({
      key: "check-info",
      label: "Vérifier vos informations officielles",
      detail: "Nom, date et lieu de naissance tels qu'ils figureront sur vos documents.",
      href: "/profile",
      done: false,
    });
  }
  if (input.unreadAnnouncements > 0) {
    items.push({
      key: "announcements",
      label: input.unreadAnnouncements === 1 ? "1 annonce non lue" : `${input.unreadAnnouncements} annonces non lues`,
      detail: "Messages de l'administration.",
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
