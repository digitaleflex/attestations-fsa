/** Données publiques de la page d'accueil, issues du catalogue réel. */
export type HomeFormation = {
  id: string;
  name: string;
  category: string;
  description: string | null;
  skills: string[];
  /** La fiche essaie `id` puis le slug du nom. */
  href: string; // `/formations/${id}`
};

/** Session d'examen publiable : identité publique, contenu masqué avant ouverture. */
export type HomeSession = {
  id: string;
  formationName: string | null; // Exam.formation?.name ; null si absent
  examName: string; // Exam.name (obligatoire)
  title: string | null; // Exam.title
  sessionLabel: string | null; // Exam.session
  scheduledAt: string | null; // ISO UTC
  opensOn: string | null; // ISO UTC effectif
  dateLabel: string; // formatAppDate(scheduledAt ?? opensOn) ou "—"
  timeLabel: string; // heure Africa/Porto-Novo « 15:30 »
  timeZoneLabel: string; // APP_TIMEZONE_LABEL
  durationLabel: string | null; // formatDurationMinutes(duration) ; null si !revealDetails
  status: "SCHEDULED" | "PUBLISHED";
  statusLabel: "Programmée" | "Publiée";
  availabilityLabel: "À venir" | "Session ouverte";
  type: "OFFICIAL" | "MOCK";
  typeLabel: "Examen officiel" | "Examen d'entraînement";
  accessLabel: string;
  revealDetails: boolean;
};
