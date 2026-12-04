export type CandidateExamStatus = "AVAILABLE" | "IN_PROGRESS" | "SUBMITTED" | "COMPLETED" | string;

export interface CandidateExam {
  id: string;
  submissionId?: string;
  examName: string;
  examDescription: string | null;
  status: CandidateExamStatus;
  /** `null` tant que les notes sont masquées (showResults=false / délibération). */
  score: number | null;
  maxScore: number | null;
  finalScore?: number | null;
  passingScore: number | null;
  passed?: boolean | null;
  startedAt: string | null;
  completedAt: string | null;
  duration: string | null;
  questionCount: number | null;
  type: string;
  formationId?: string | null;
  isAvailable: boolean;
  scheduledAt: string | null;
  opensOn?: string | null;
  locked?: boolean;
  opensAt?: string | null;
  /** Motif serveur d'un blocage qui n'est pas une simple ouverture future. */
  blockedReason?: string | null;
}

export interface CandidateExamStats {
  total: number;
  available: number;
  completed: number;
  inProgress: number;
  passed: number;
}

export interface CandidateAttestation {
  id: string;
  code: string;
  fullName: string;
  status: string;
  type: string;
  issuedAt?: string | null;
  isLocked?: boolean;
  lockReason?: string | null;
  formationId?: string | null;
  formation?: { id?: string; name?: string | null; category?: string | null } | null;
}
