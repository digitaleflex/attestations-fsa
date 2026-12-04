export interface QuestionOption {
  id: string;
  text: string;
}

export interface Question {
  id: string;
  text: string;
  /** Type persisté (OPEN / SINGLE_CHOICE / …). Une question `OPEN` ne rend jamais d'option. */
  type?: string | null;
  /** Ordre configuré ; l'API trie déjà, le client retrie pour garantir l'ordre. */
  order?: number | null;
  options?: QuestionOption[];
  /** Question facultative si false ; obligatoire par défaut. */
  isRequired?: boolean | null;
}

export interface ExamPart {
  id: string;
  title: string;
  order: number;
  type: string;
  points: number;
  scenario?: string;
  mode?: string;
  questions: Question[];
}

export interface ExamData {
  id: string;
  name: string;
  description: string;
  duration: number;
  part1Enabled: boolean;
  part2Enabled: boolean;
  part3Enabled: boolean;
  part1Points: number;
  part2Points: number;
  part3Points: number;
  part1Questions: number;
  part2Questions: number;
  part3Subject: string | null;
  passingScore: number;
  randomizeQuestions: boolean;
  showResults: boolean;
  part1AutoGrade?: boolean;
  type?: string;
  status: string;
  totalPoints: number;
  parts: ExamPart[];
}
