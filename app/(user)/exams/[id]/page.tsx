"use client";

import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Progress } from "@/components/ui/progress";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  BookOpen,
  CheckCircle,
  ChevronLeft,
  ChevronRight,
  Clock,
  Eye,
  FileText,
  Loader2,
  PenTool,
  RefreshCw,
  Save,
  WifiOff,
} from "lucide-react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useParams, useRouter } from "next/navigation";
import { toast } from "sonner";
import { apiFetch, ApiError } from "@/lib/api-client";
import { ExamInstructions } from "./_components/ExamInstructions";
import {
  OpenQuestions,
  OpenQuestionField,
  RequiredMark,
} from "./_components/OpenQuestions";
import type { ExamData, ExamPart, Question, QuestionOption } from "./_components/types";
import {
  findMissingRequired,
  missingRequiredPoints,
  type CompletenessPart,
} from "@/lib/exams/completeness";
import {
  candidateAnswerKeysForPart,
  isOpenPartType,
  usesQcmRenderer,
  type OpenQuestionView,
} from "@/lib/exams/candidate-exam";
import type { ExamDraft } from "@/lib/exam-draft";
import {
  chooseDraft,
  DraftSyncQueue,
  DRAFT_DEBOUNCE_MS,
  DRAFT_FALLBACK_INTERVAL_MS,
  isValidDraftSnapshot,
  localDraftKey,
  nextRevision,
  normalizeRevision,
  parseLocalDraft,
  serializeLocalDraft,
  type DraftSnapshot,
} from "@/lib/exams/draft-sync";

type SaveState = "idle" | "pending" | "saving" | "saved" | "offline" | "error";
interface ExamSessionResponse {
  id: string;
  duration: number;
  /** Échéance ISO posée par /start ; seule source de resynchronisation. */
  expiresAt?: string | null;
  identityReminder?: boolean;
  identityMessage?: string;
}
interface DraftResponse {
  draft: ExamDraft | null;
  available?: boolean;
  code?: string;
}

function toDraftSnapshot(draft: ExamDraft | null | undefined): DraftSnapshot | null {
  if (!draft || !isValidDraftSnapshot(draft)) return null;
  // Le garde-ci-dessus resserre le type vers DraftSnapshot ; on relit les
  // champs serveur via ExamDraft pour garder l'horodatage de frappe.
  const updatedAt = (draft as ExamDraft).updatedAt;
  return {
    answers: Object.fromEntries(Object.entries(draft.answers)),
    timeRemaining: draft.timeRemaining,
    currentPart: draft.currentPart,
    revision: normalizeRevision(draft.revision),
    // `updatedAt` est l'horodatage de frappe du candidat ; `lastSync` est
    // conservé pour les brouillons historiques sans `updatedAt`.
    lastSync:
      typeof updatedAt === "string" && !Number.isNaN(Date.parse(updatedAt))
        ? updatedAt
        : draft.lastSync,
    syncedAt: (draft as ExamDraft).syncedAt,
  };
}

function isCaseStudyPart(part: ExamPart) {
  return part.type === "CASE_STUDY";
}

function isQcmQuestion(question: Question) {
  return (question.options?.length ?? 0) > 0;
}

function partAnswerKeys(part: ExamPart) {
  // Une seule convention pour le résumé et la sauvegarde : les identifiants
  // des questions configurées, dans l'ordre. Le repli `part3` ne concerne que
  // l'étude de cas legacy sans question ; `part2` n'est jamais réintroduit
  // pour une partie OPEN dont les questions sont rendues (#478).
  return candidateAnswerKeysForPart(part);
}

export default function ExamSessionPage() {
  const router = useRouter();
  const params = useParams();
  const id = params?.id as string;

  const [currentPartIndex, setCurrentPartIndex] = useState(0);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [timeRemaining, setTimeRemaining] = useState(3600);
  const [showInstructions, setShowInstructions] = useState(true);
  const [agreedToRules, setAgreedToRules] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  // `true` quand le serveur a répondu : l'overlay affiche 100 % + la coche.
  const [submitDone, setSubmitDone] = useState(false);
  const [showSubmitDialog, setShowSubmitDialog] = useState(false);
  const [saveState, setSaveState] = useState<SaveState>("idle");
  const [lastSaved, setLastSaved] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const [showCaseSubject, setShowCaseSubject] = useState<Record<string, boolean>>({});
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  // Échéance serveur (`/start`) : le minuteur local dérive (throttling des
  // onglets, horloge). Resynchronisé toutes les 30 s ci-dessous.
  const expiresAtRef = useRef<number | null>(null);
  // État de synchronisation : les réfs sont la source de vérité pour les
  // callbacks réseau (elles ne jamais attendre un re-render).
  const revisionRef = useRef(0);
  const lastEditRef = useRef(new Date().toISOString());
  const dirtyRef = useRef(false);
  // Capturé AVANT tout effet : l'effet d'écriture locale ne doit jamais
  // écraser la copie du candidat avant que la restauration ne l'ait lue.
  const initialLocalRef = useRef<DraftSnapshot | null>(
    typeof window !== "undefined" && id
      ? parseLocalDraft(localStorage.getItem(localDraftKey(id)))
      : null,
  );
  const localWriteRef = useRef(false);
  const restoreAppliedRef = useRef(false);
  const autoSubmitAttemptedRef = useRef(false);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const queueRef = useRef<DraftSyncQueue | null>(null);
  const flushRef = useRef<() => Promise<void>>(async () => {});
  const resyncRef = useRef<() => Promise<void>>(async () => {});

  const { data: exam, isLoading: examLoading } = useQuery({
    queryKey: ["exam", id],
    queryFn: () => apiFetch(`/api/exams/${id}`) as Promise<ExamData>,
    staleTime: 5 * 60 * 1000,
  });

  const draftQuery = useQuery<DraftResponse>({
    queryKey: ["exam-draft", id],
    queryFn: () => apiFetch<DraftResponse>(`/api/exams/${id}/draft`),
    staleTime: 0,
    retry: false,
    enabled: !showInstructions && !!id,
  });

  const parts = useMemo(
    () => [...(exam?.parts ?? [])].sort((a, b) => a.order - b.order),
    [exam?.parts],
  );

  const answersRef = useRef(answers);
  const timeRef = useRef(timeRemaining);
  const partRef = useRef(currentPartIndex);
  answersRef.current = answers;
  timeRef.current = timeRemaining;
  partRef.current = currentPartIndex;

  const startTimer = useCallback(() => {
    if (timerRef.current) return;
    timerRef.current = setInterval(() => {
      setTimeRemaining((previous) => (previous <= 1 ? 0 : previous - 1));
    }, 1000);
  }, []);

  // Resynchronisation sur l'échéance serveur : le minuteur local est une
  // approximation (throttling d'onglet, dérive d'horloge). Sans `expiresAt`
  // (session historique), on conserve le compte à rebours local.
  useEffect(() => {
    if (showInstructions || !id) return;
    const syncFromServer = () => {
      if (expiresAtRef.current == null) return;
      setTimeRemaining(
        Math.max(0, Math.ceil((expiresAtRef.current - Date.now()) / 1000)),
      );
    };
    const skew = setInterval(syncFromServer, 30_000);
    return () => clearInterval(skew);
  }, [showInstructions, id]);

  useEffect(
    () => () => {
      if (timerRef.current) clearInterval(timerRef.current);
    },
    [],
  );

  useEffect(() => {
    // Alerte à 10 minutes : le candidat encore incomplet risque un refus
    // d'auto-soumission (422 INCOMPLETE_REQUIRED). Calculé sur les réfs
    // (jamais une version périmée du state) au passage exact du seuil.
    if (!showInstructions && timeRemaining === 600) {
      const missing = findMissingRequired(
        parts as unknown as CompletenessPart[],
        answersRef.current,
      );
      setAnnouncement(
        missing.length > 0
          ? `Il reste 10 minutes. Attention : ${missing.length} question(s) obligatoire(s) sans réponse — la soumission serait refusée.`
          : "Il reste 10 minutes. Toutes les questions obligatoires sont renseignées.",
      );
      return;
    }
    const threshold = [300, 60].find((value) => timeRemaining === value);
    if (threshold) {
      setAnnouncement(
        `Il reste ${threshold / 60} minute${threshold > 60 ? "s" : ""} à votre examen.`,
      );
    }
    if (timeRemaining === 0) {
      setAnnouncement("Le temps est écoulé. Votre examen va être soumis.");
    }
  }, [showInstructions, timeRemaining, parts]);

  const startMutation = useMutation<ExamSessionResponse, Error, void>({
    mutationFn: () =>
      apiFetch<ExamSessionResponse>(`/api/exams/${id}/start`, { method: "POST" }),
    onSuccess: (data) => {
      setTimeRemaining(data.duration || 3600);
      expiresAtRef.current = data.expiresAt ? Date.parse(data.expiresAt) : null;
      startTimer();
      if (data.identityReminder) {
        toast.info(
          data.identityMessage ||
            "Pensez à soumettre votre pièce d'identité : elle sera exigée pour votre attestation.",
        );
      }
    },
    onError: (error) => {
      toast.error(error.message || "Impossible de démarrer l'examen");
      router.push("/exams");
    },
  });

  const deleteDraftMutation = useMutation<void, Error, void>({
    mutationFn: () =>
      apiFetch<void>(`/api/exams/${id}/draft?v=${Date.now()}`, { method: "DELETE" }),
  });

  const submitMutation = useMutation<void, Error, Record<string, string>>({
    mutationFn: (finalAnswers) =>
      apiFetch<void>(`/api/exams/${id}/submit?v=${Date.now()}`, {
        method: "POST",
        body: JSON.stringify({ answers: finalAnswers }),
      }),
    onSuccess: () => {
      setSubmitDone(true);
      toast.success("Examen soumis avec succès !");
      localStorage.removeItem(localDraftKey(id));
      // Plus aucune écriture différée ne doit ressusciter le brouillon supprimé.
      queueRef.current?.stop();
      deleteDraftMutation.mutate();
      if (timerRef.current) clearInterval(timerRef.current);
      router.push("/results");
    },
    onError: (error) => {
      // Le dialogue reste ouvert : le candidat peut réessayer sans perdre
      // ni ses réponses ni le résumé.
      const expired = /temps écoulé|délai.*dépassé|durée.*dépassée/i.test(
        error.message || "",
      );
      const detail = expired
        ? "Temps écoulé : la durée de l'examen est dépassée. Votre session va être clôturée automatiquement."
        : error.message && error.message.includes("obligatoire")
          ? error.message
          : "Erreur lors de la soumission. Vos réponses sont conservées.";
      if (expired) {
        setAnnouncement(
          "Temps écoulé. La soumission automatique a échoué car le délai est dépassé. Votre session va être clôturée.",
        );
      }
      toast.error(detail);
      setIsSubmitting(false);
      setShowSubmitDialog(true);
      queueRef.current?.resume();
    },
  });

  useEffect(() => {
    if (!examLoading && !exam) router.push("/exams");
  }, [examLoading, exam, router]);

  /** Photographie cohérente des réfs (jamais une version périmée du state). */
  const snapshot = useCallback((): DraftSnapshot => ({
    answers: Object.fromEntries(Object.entries(answersRef.current)),
    timeRemaining: timeRef.current,
    currentPart: partRef.current + 1,
    revision: revisionRef.current,
    lastSync: lastEditRef.current,
  }), []);

  const applyDraft = useCallback(
    (draft: DraftSnapshot, confirmedByServer: boolean) => {
      const restoredAnswers = Object.fromEntries(Object.entries(draft.answers));
      setAnswers(restoredAnswers);
      answersRef.current = restoredAnswers;
      // Le chrono ne vient JAMAIS du brouillon : seule l'échéance serveur
      // (`ExpiresAt`, renvoyée par /start) fait foi. Restaurer la valeur
      // sauvegardée offrait un temps fictif après rechargement.
      const restoredPart = Math.max(
        0,
        Math.min(
          Math.max(0, parts.length - 1),
          Math.max(1, draft.currentPart || 1) - 1,
        ),
      );
      setCurrentPartIndex(restoredPart);
      partRef.current = restoredPart;
      revisionRef.current = Math.max(revisionRef.current, normalizeRevision(draft.revision));
      lastEditRef.current = draft.lastSync || new Date().toISOString();
      dirtyRef.current = !confirmedByServer;
      if (confirmedByServer) {
        setSaveState("saved");
        setLastSaved(new Date().toLocaleTimeString("fr-FR"));
      } else {
        setSaveState("pending");
      }
    },
    [parts.length],
  );

  // Une seule requête en vol ; les modifications pendant le vol remplacent
  // la version en attente. L'API confirme avant tout affichage « sauvegardé ».
  useEffect(() => {
    if (showInstructions || !id) return;
    const queue = new DraftSyncQueue({
      send: async (draft) => {
        try {
          const result = await apiFetch<{ saved?: boolean; revision?: number }>(
            `/api/exams/${id}/draft`,
            {
              method: "POST",
              body: JSON.stringify({ ...draft, updatedAt: draft.lastSync }),
            },
            false,
          );
          return {
            saved: result.saved === true,
            revision: normalizeRevision(result.revision),
          };
        } catch (error) {
          return {
            saved: false,
            revision: -1,
            code: error instanceof ApiError ? error.code : undefined,
          };
        }
      },
      onState: (state, ack, _sent) => {
        if (state === "saving") {
          setSaveState("saving");
          return;
        }
        if (state === "saved") {
          // Une réponse ancienne ou une frappe intervenue pendant le vol ne
          // doit jamais afficher « sauvegardé ». Seule la révision la plus
          // récente du client peut faire passer l'état à « saved ».
          if (
            ack &&
            normalizeRevision(ack.revision) === revisionRef.current &&
            !queueRef.current?.hasPending
          ) {
            dirtyRef.current = false;
            setSaveState("saved");
            setLastSaved(new Date().toLocaleTimeString("fr-FR"));
          }
          return;
        }
        setSaveState(navigator.onLine ? "error" : "offline");
      },
      onStale: () => {
        void resyncRef.current();
      },
    });
    queueRef.current = queue;
    return () => {
      queue.stop();
      queueRef.current = null;
    };
  }, [id, showInstructions]);

  const flushDraft = useCallback(async () => {
    if (showInstructions || !id || !queueRef.current) return;
    if (debounceRef.current) {
      clearTimeout(debounceRef.current);
      debounceRef.current = null;
    }
    await queueRef.current.enqueue(snapshot());
  }, [id, showInstructions, snapshot]);
  flushRef.current = flushDraft;

  const resyncDraft = useCallback(async () => {
    if (showInstructions || !id) return;
    try {
      const response = await apiFetch<DraftResponse>(
        `/api/exams/${id}/draft?v=${Date.now()}`,
        {},
        false,
      );
      const server = toDraftSnapshot(response.draft);
      const choice = chooseDraft(snapshot(), server);
      if (choice?.source === "server" && server) {
        if (normalizeRevision(server.revision) > revisionRef.current) {
          applyDraft(server, true);
          toast.info("Brouillon resynchronisé depuis le serveur");
        }
        return;
      }
      if (choice?.needsPush) {
        dirtyRef.current = true;
        setSaveState((previous) =>
          previous === "offline" || previous === "error" ? previous : "pending",
        );
        await flushRef.current();
      }
    } catch {
      // Reconnexion réussie mais lecture impossible : on repousse le local
      // plutôt que de perdre les dernières frappes.
      setSaveState(navigator.onLine ? "error" : "offline");
      if (dirtyRef.current) await flushRef.current();
    }
  }, [applyDraft, id, showInstructions, snapshot]);
  resyncRef.current = resyncDraft;

  const scheduleSave = useCallback(() => {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => {
      debounceRef.current = null;
      void flushRef.current();
    }, DRAFT_DEBOUNCE_MS);
  }, []);

  const markDirty = useCallback(() => {
    dirtyRef.current = true;
    revisionRef.current = nextRevision(revisionRef.current);
    lastEditRef.current = new Date().toISOString();
    setSaveState((previous) =>
      previous === "offline" || previous === "error" ? previous : "pending",
    );
    scheduleSave();
  }, [scheduleSave]);

  // Restauration UNIQUE et déterministe. Le choix n'est appliqué qu'une fois,
  // même si React Query refetch : jamais une réponse serveur plus ancienne
  // n'écrase une frappe en cours.
  useEffect(() => {
    if (showInstructions || !id || restoreAppliedRef.current) return;
    if (!draftQuery.data && !draftQuery.isError) return;
    restoreAppliedRef.current = true;
    // Repli uniquement si aucune écriture locale n'a encore eu lieu.
    if (!initialLocalRef.current && !localWriteRef.current) {
      initialLocalRef.current = parseLocalDraft(localStorage.getItem(localDraftKey(id)));
    }
    // Redis indisponible (503) : on garde la copie locale, sans jamais la
    // remplacer par un brouillon vide.
    const server =
      draftQuery.data?.available === false || draftQuery.isError
        ? null
        : toDraftSnapshot(draftQuery.data?.draft);
    const choice = chooseDraft(initialLocalRef.current, server);
    if (!choice) return;
    applyDraft(choice.chosen, choice.source === "server");
    if (choice.needsPush) {
      revisionRef.current = nextRevision(choice.chosen.revision);
      lastEditRef.current = new Date().toISOString();
      dirtyRef.current = true;
      setSaveState("pending");
      void flushRef.current();
    } else {
      toast.info(
        choice.source === "server"
          ? "Brouillon serveur récupéré"
          : "Brouillon local récupéré",
      );
    }
  }, [applyDraft, draftQuery.data, draftQuery.isError, id, showInstructions]);

  // Copie locale synchrone : un rafraîchissement immédiat après une frappe
  // retrouve le texte même si la requête réseau n'est pas encore partie.
  useEffect(() => {
    if (showInstructions || !id) return;
    try {
      localWriteRef.current = true;
      localStorage.setItem(localDraftKey(id), serializeLocalDraft(snapshot()));
    } catch {
      // Quota dépassé : l'examen continue, le serveur reste la sauvegarde.
    }
  }, [answers, currentPartIndex, id, showInstructions, snapshot, timeRemaining]);

  // Secours périodique, reconnexion et fermeture d'onglet.
  useEffect(() => {
    if (showInstructions || !id) return;
    const interval = setInterval(() => {
      if (dirtyRef.current || queueRef.current?.hasPending) void flushRef.current();
    }, DRAFT_FALLBACK_INTERVAL_MS);

    const onOnline = () => void resyncRef.current();
    const onOffline = () => setSaveState("offline");
    const onVisibility = () => {
      if (document.visibilityState === "visible") void resyncRef.current();
      else void flushRef.current();
    };
    const onPageHide = () => {
      if (!dirtyRef.current) return;
      const payload = JSON.stringify({
        ...snapshot(),
        updatedAt: lastEditRef.current,
      });
      // `keepalive` survivre à la fermeture de l'onglet ; la clé locale reste
      // de toute façon disponible au prochain chargement.
      try {
        void fetch(`/api/exams/${id}/draft`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: payload,
          keepalive: true,
          credentials: "same-origin",
        });
      } catch {
        // Le brouillon local reste intact.
      }
    };

    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", onPageHide);
    return () => {
      clearInterval(interval);
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", onPageHide);
    };
  }, [id, showInstructions, snapshot]);

  const handleAnswerChange = useCallback(
    (questionId: string, value: string) => {
      markDirty();
      setAnswers((previous) => ({ ...previous, [questionId]: value }));
    },
    [markDirty],
  );

  const changePart = useCallback(
    (next: number) => {
      if (next === partRef.current) return;
      markDirty();
      setCurrentPartIndex(next);
    },
    [markDirty],
  );

  const requestSubmitConfirmation = () => {
    if (!isSubmitting) setShowSubmitDialog(true);
  };

  // Retour direct à une question signalée comme manquante dans le résumé.
  const [focusQuestion, setFocusQuestion] = useState<string | null>(null);
  const jumpToQuestion = useCallback(
    (partIndex: number, questionId: string | null) => {
      setShowSubmitDialog(false);
      changePart(partIndex);
      setFocusQuestion(questionId);
    },
    [changePart],
  );
  useEffect(() => {
    if (!focusQuestion || showSubmitDialog) return;
    const timer = setTimeout(() => {
      document
        .getElementById(`q-${focusQuestion}`)
        ?.scrollIntoView({ behavior: "smooth", block: "center" });
      document
        .getElementById(`q-${focusQuestion}`)
        ?.focus({ preventScroll: true });
      setFocusQuestion(null);
    }, 60);
    return () => clearTimeout(timer);
  }, [focusQuestion, showSubmitDialog, currentPartIndex]);

  const handleSubmit = () => {
    if (isSubmitting) return;
    setIsSubmitting(true);
    setSubmitDone(false);
    setShowSubmitDialog(false);
    // Garantit que la file d'écriture est vidée avant la soumission :
    // aucune requête différée ne peut repartir après la suppression du brouillon.
    void (async () => {
      try {
        await flushRef.current();
      } catch {
        // La soumission embarque de toute façon les réponses en mémoire.
      }
      submitMutation.mutate(answersRef.current);
    })();
  };

  const handleSubmitRef = useRef(handleSubmit);
  handleSubmitRef.current = handleSubmit;
  useEffect(() => {
    if (
      !showInstructions &&
      timeRemaining <= 0 &&
      !isSubmitting &&
      !autoSubmitAttemptedRef.current
    ) {
      // Une seule tentative automatique : si le serveur refuse (questions
      // obligatoires manquantes ou délai dépassé), laisser le candidat agir
      // au lieu de reboucler sur le même POST jusqu'au rate-limit.
      autoSubmitAttemptedRef.current = true;
      handleSubmitRef.current();
    }
  }, [isSubmitting, showInstructions, timeRemaining]);

  const formatTime = (seconds: number) =>
    `${Math.floor(seconds / 60).toString().padStart(2, "0")}:${(seconds % 60)
      .toString()
      .padStart(2, "0")}`;
  const accessibleTime = (seconds: number) => {
    const minutes = Math.floor(seconds / 60);
    const remainingSeconds = seconds % 60;
    return `Temps restant : ${minutes} minute${minutes > 1 ? "s" : ""} et ${remainingSeconds} seconde${remainingSeconds > 1 ? "s" : ""}`;
  };

  if (examLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="text-center">
          <div className="animate-spin w-8 h-8 border-4 border-brand border-t-transparent rounded-full mx-auto mb-3" />
          <p className="text-slate-500">Chargement de l'examen...</p>
        </div>
      </div>
    );
  }

  if (showInstructions && exam) {
    return (
      <ExamInstructions
        exam={exam}
        agreedToRules={agreedToRules}
        onAgreedChange={setAgreedToRules}
        onStart={() => {
          setShowInstructions(false);
          startMutation.mutate();
        }}
      />
    );
  }

  if (!exam) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <p className="text-slate-500">Redirection...</p>
      </div>
    );
  }

  const activePart = parts[currentPartIndex];
  const totalParts = parts.length;
  const progressValue = totalParts <= 1 ? 100 : (currentPartIndex / (totalParts - 1)) * 100;

  const partSummaries = parts.map((part) => {
    const keys = partAnswerKeys(part);
    const answered = keys.filter((key) => (answers[key] || "").trim()).length;
    return { part, keys, answered, total: keys.length };
  });
  const answeredCount = partSummaries.reduce((sum, p) => sum + p.answered, 0);
  const expectedAnswers = partSummaries.reduce((sum, p) => sum + p.total, 0);
  const unansweredCount = Math.max(0, expectedAnswers - answeredCount);

  // Règles de complétude partagées avec le serveur : tant qu'une question
  // obligatoire est sans réponse, la soumission est interdite des deux côtés.
  const missingRequired = findMissingRequired(
    parts as unknown as CompletenessPart[],
    answers,
  );
  const missingByPart = new Map<number, typeof missingRequired>();
  for (const m of missingRequired) {
    const list = missingByPart.get(m.partIndex) ?? [];
    list.push(m);
    missingByPart.set(m.partIndex, list);
  }
  const missingPoints = missingRequiredPoints(missingRequired);
  const canConfirm = missingRequired.length === 0 && !isSubmitting;

  // Contextes d'épreuve (énoncés des parties) : affichés en UN bloc
  // persistant au-dessus de la partie en cours, quelle que soit l'étape.
  // Le candidat garde l'énoncé sous les yeux sans revenir en arrière ;
  // le <details> n'est pas remonté par la navigation (état ouvert/fermé conservé).
  const contextParts = parts.filter(
    (part) => typeof part.scenario === "string" && part.scenario.trim().length > 0,
  );

  const saveLabel =
    saveState === "pending"
      ? "Modifications en cours de sauvegarde…"
      : saveState === "saving"
        ? "Sauvegarde en cours…"
        : saveState === "saved"
          ? `Sauvegardé${lastSaved ? ` à ${lastSaved}` : ""}`
          : saveState === "offline"
            ? "Hors ligne — réponses conservées sur cet appareil"
            : saveState === "error"
              ? "Erreur de sauvegarde — vos réponses restent conservées localement"
              : "Sauvegarde automatique";

  return (
    <div className="min-h-screen bg-slate-50">
      <div aria-live="assertive" aria-atomic="true" className="sr-only">
        {announcement}
      </div>
      <header className="bg-white border-b shadow-sm sticky top-0 z-10">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-3 sm:py-4 flex flex-col sm:flex-row gap-4 sm:items-center justify-between">
          <div className="flex items-center gap-2 sm:gap-3">
            <div className="shrink-0 w-8 h-8 sm:w-10 sm:h-10 rounded-lg flex items-center justify-center bg-brand">
              <BookOpen className="w-4 h-4 sm:w-5 sm:h-5 text-white" />
            </div>
            <div className="min-w-0">
              <h1 className="font-bold text-slate-800 text-sm sm:text-base truncate">{exam.name}</h1>
              <p className="text-xs sm:text-xs text-slate-500">
                Partie {Math.min(currentPartIndex + 1, Math.max(totalParts, 1))} sur {totalParts}
              </p>
            </div>
          </div>
          <div className="flex items-center justify-between sm:justify-end gap-3 sm:gap-4 border-t sm:border-t-0 pt-3 sm:pt-0">
            <div
              role="timer"
              aria-label={accessibleTime(timeRemaining)}
              aria-live="off"
              className={`flex items-center gap-1.5 sm:gap-2 px-3 sm:px-4 py-1.5 sm:py-2 rounded-lg ${timeRemaining < 300 ? "bg-red-100 text-red-700" : "bg-slate-100 text-slate-700"}`}
            >
              <Clock className={`w-4 h-4 sm:w-5 sm:h-5 ${timeRemaining < 300 ? "animate-pulse" : ""}`} aria-hidden="true" />
              <span className="font-mono font-bold text-sm sm:text-lg" aria-hidden="true">{formatTime(timeRemaining)}</span>
            </div>
            <Button
              variant="outline"
              size="sm"
              onClick={requestSubmitConfirmation}
              disabled={isSubmitting}
              className="gap-2 text-xs sm:text-sm h-11 sm:h-10 px-4"
            >
              <Save className="w-4 h-4" aria-hidden="true" />
              {isSubmitting ? "Soumission…" : "Soumettre"}
            </Button>
          </div>
        </div>
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-2">
          <Progress value={progressValue} className="h-2" />
        </div>
      </header>

      <div
        className="max-w-7xl mx-auto px-4 sm:px-6 py-2 text-xs"
        role="status"
        data-save-state={saveState}
      >
        {saveState === "offline" && <WifiOff className="inline w-3 h-3 mr-1" aria-hidden="true" />}
        {saveLabel}
        {(saveState === "error" || saveState === "offline") && (
          <Button variant="link" size="sm" className="h-auto p-0 ml-1" onClick={() => void flushDraft()}>
            <RefreshCw className="w-3 h-3 mr-1" aria-hidden="true" />
            Réessayer
          </Button>
        )}
      </div>

      <main className="max-w-7xl mx-auto px-4 sm:px-6 py-6 sm:py-8">
        {contextParts.length > 0 && (
          <details
            open
            className="group rounded-xl border border-slate-200 bg-white shadow-sm overflow-hidden mb-6"
          >
            <summary className="cursor-pointer flex items-center justify-between gap-2 p-3 sm:p-4 bg-slate-50 select-none list-none">
              <span className="flex items-center gap-2 font-bold text-slate-700 text-sm">
                <BookOpen className="w-4 h-4 text-slate-600" aria-hidden="true" />
                Contexte de l&apos;épreuve
              </span>
              <ChevronRight className="w-4 h-4 text-app-muted transition-transform group-open:rotate-90" aria-hidden="true" />
            </summary>
            <div className="p-3 sm:p-4 bg-white border-t border-slate-100 space-y-4">
              {contextParts.map((part, index) => (
                <div key={part.id}>
                  {contextParts.length > 1 && (
                    <p className="text-xs font-bold text-slate-500 mb-1">
                      Partie {parts.indexOf(part) + 1} — {part.title}
                    </p>
                  )}
                  <p className="text-sm sm:text-base text-slate-700 whitespace-pre-wrap leading-relaxed">
                    {part.scenario}
                  </p>
                  {index < contextParts.length - 1 && (
                    <hr className="mt-4 border-slate-100" />
                  )}
                </div>
              ))}
            </div>
          </details>
        )}
        {!activePart ? (
          <Card className="p-6 bg-white shadow-sm">
            <p className="text-slate-600">Aucune partie disponible pour cet examen.</p>
          </Card>
        ) : (
          <Card className="p-6 bg-white shadow-sm">
            <div className="flex items-center gap-2 mb-6">
              <div className="w-10 h-10 rounded-lg bg-slate-100 flex items-center justify-center">
                {isCaseStudyPart(activePart) ? (
                  <BookOpen className="w-5 h-5 text-amber-600" />
                ) : activePart.type === "QCM" ? (
                  <FileText className="w-5 h-5 text-blue-600" />
                ) : (
                  <PenTool className="w-5 h-5 text-slate-600" />
                )}
              </div>
              <div>
                <h2 className="text-xl font-bold text-slate-800">
                  Partie {currentPartIndex + 1} - {isCaseStudyPart(activePart) ? "Étude de cas" : activePart.type === "QCM" ? "QCM" : "Questions ouvertes"}
                </h2>
                <p className="text-sm text-slate-500">
                  {activePart.title} • {activePart.questions.length} question{activePart.questions.length > 1 ? "s" : ""} • {activePart.points} points
                </p>
              </div>
            </div>

            {isCaseStudyPart(activePart) ? (
              <>
                <CaseStudyPart
                  part={activePart}
                  answers={answers}
                  showSubject={!!showCaseSubject[activePart.id]}
                  onShowSubject={() => setShowCaseSubject((s) => ({ ...s, [activePart.id]: true }))}
                  onAnswerChange={handleAnswerChange}
                />
                <PartNavigation
                  currentPartIndex={currentPartIndex}
                  totalParts={totalParts}
                  isSubmitting={isSubmitting}
                  onPrev={() => changePart(Math.max(0, partRef.current - 1))}
                  onNext={() => changePart(Math.min(totalParts - 1, partRef.current + 1))}
                  onSubmit={requestSubmitConfirmation}
                />
              </>
            ) : usesQcmRenderer(activePart) ? (
              <QcmQuestions
                questions={activePart.questions}
                answers={answers}
                onAnswerChange={handleAnswerChange}
                onNextPart={() => changePart(Math.min(totalParts - 1, partRef.current + 1))}
                onSubmit={requestSubmitConfirmation}
                isLastPart={currentPartIndex >= totalParts - 1}
                isSubmitting={isSubmitting}
                focusQuestionId={focusQuestion}
              />
            ) : (
              <>
                {isOpenPartType(activePart.type) ? (
                  <OpenQuestions
                    part={activePart}
                    answers={answers}
                    onAnswerChange={handleAnswerChange}
                  />
                ) : (
                  <div className="space-y-6">
                    {activePart.questions.map((question, idx) => (
                      <QuestionField
                        key={question.id}
                        question={question}
                        index={idx}
                        value={answers[question.id] || ""}
                        onChange={(value) => handleAnswerChange(question.id, value)}
                      />
                    ))}
                  </div>
                )}
                <PartNavigation
                  currentPartIndex={currentPartIndex}
                  totalParts={totalParts}
                  isSubmitting={isSubmitting}
                  onPrev={() => changePart(Math.max(0, partRef.current - 1))}
                  onNext={() => changePart(Math.min(totalParts - 1, partRef.current + 1))}
                  onSubmit={requestSubmitConfirmation}
                />
              </>
            )}
          </Card>
        )}
      </main>

      <AlertDialog open={showSubmitDialog} onOpenChange={setShowSubmitDialog}>
        <AlertDialogContent className="max-h-[90dvh] overflow-y-auto bg-white dark:bg-slate-900">
          <AlertDialogHeader>
            <AlertDialogTitle>Résumé de votre examen</AlertDialogTitle>
            <AlertDialogDescription>
              {missingRequired.length > 0
                ? "Des questions obligatoires sont sans réponse : complétez-les pour soumettre. Vos réponses déjà saisies sont conservées."
                : "Vérifiez vos réponses avant la soumission. Cette action est définitive."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 p-4 text-sm">
            <p className="text-slate-800 dark:text-slate-100"><strong>{answeredCount} / {expectedAnswers}</strong> réponses renseignées</p>
            <ul className="mt-3 space-y-2 text-slate-600 dark:text-slate-300" aria-label="Détail des réponses">
              {partSummaries.map(({ part, answered, total }, partIndex) => {
                const missing = missingByPart.get(partIndex) ?? [];
                return (
                  <li key={part.id} className="flex flex-wrap items-center gap-2">
                    <span>
                      {part.title} : {answered} / {total}
                      {missing.length === 0 && total > 0 && (
                        <span className="ml-2 rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-bold text-emerald-700">
                          Complète
                        </span>
                      )}
                      {missing.length > 0 && (
                        <span className="ml-2 rounded-full bg-rose-100 px-2 py-0.5 text-xs font-bold text-rose-700">
                          {missing.length} obligatoire{missing.length > 1 ? "s" : ""} manquante{missing.length > 1 ? "s" : ""}
                        </span>
                      )}
                    </span>
                    {missing.length > 0 && (
                      <span className="flex flex-wrap gap-1" role="group" aria-label={`Questions manquantes de ${part.title}`}>
                        {missing.map((m) => (
                          <Button
                            key={m.key}
                            type="button"
                            variant="outline"
                            size="sm"
                            className="h-9 min-h-[36px] px-2.5 text-xs font-bold"
                            onClick={() => jumpToQuestion(m.partIndex, m.questionId ?? m.key)}
                            aria-label={`Revenir à la question ${m.number} de ${part.title}${m.points ? `, ${m.points} points en jeu` : ""}`}
                          >
                            Q{m.number} — Revoir
                          </Button>
                        ))}
                      </span>
                    )}
                  </li>
                );
              })}
            </ul>
            {missingRequired.length > 0 ? (
              <p className="mt-3 rounded-xl border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/60 p-3 text-sm font-medium text-rose-800 dark:text-rose-200" role="alert">
                Soumission bloquée : {missingRequired.length} réponse{missingRequired.length > 1 ? "s" : ""} obligatoire{missingRequired.length > 1 ? "s" : ""} manquante{missingRequired.length > 1 ? "s" : ""}
                {missingPoints > 0 ? ` (${missingPoints} point${missingPoints > 1 ? "s" : ""} non tenté${missingPoints > 1 ? "s" : ""})` : ""}.
                Revenez aux questions ci-dessus — aucune réponse saisie n'est perdue.
              </p>
            ) : (
              unansweredCount > 0 && (
                <p className="mt-3 text-amber-700 dark:text-amber-300">
                  {unansweredCount} réponse{unansweredCount > 1 ? "s" : ""} facultative{unansweredCount > 1 ? "s" : ""} sans contenu : elle{unansweredCount > 1 ? "s" : ""} sera notée{unansweredCount > 1 ? "s" : ""} 0. Vous pouvez soumettre.
                </p>
              )
            )}
            <p className="mt-3 text-slate-500 dark:text-slate-400">Vos réponses sont conservées jusqu’à la confirmation.</p>
          </div>
          <AlertDialogFooter className="flex-col-reverse sm:flex-row gap-2">
            <AlertDialogCancel className="min-h-11">Continuer l’examen</AlertDialogCancel>
            <AlertDialogAction
              onClick={(event) => {
                event.preventDefault();
                handleSubmit();
              }}
              disabled={!canConfirm}
              aria-disabled={!canConfirm}
              title={missingRequired.length > 0 ? "Complétez les questions obligatoires pour activer la soumission" : "Soumettre définitivement"}
            >
              Confirmer la soumission
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {isSubmitting && <SubmitProgressOverlay done={submitDone} />}
    </div>
  );
}

/**
 * Écran animé d'envoi : barre + % + étapes. Mémorisé ET autonome : la
 * progression vit dans son propre état, la page d'examen ne re-rend pas à
 * chaque palier (180 ms). `done` fige à 100 % avec la coche de succès.
 */
const SubmitProgressOverlay = memo(function SubmitProgressOverlay({
  done,
}: {
  done: boolean;
}) {
  const [progress, setProgress] = useState(0);

  useEffect(() => {
    if (done) {
      setProgress(100);
      return;
    }
    setProgress(0);
    const timer = setInterval(() => {
      setProgress((previous) => {
        if (previous >= 90) return 90;
        return Math.min(90, previous + 3 + Math.floor(Math.random() * 5));
      });
    }, 180);
    return () => clearInterval(timer);
  }, [done]);

  const stepLabel =
    progress >= 100
      ? "Copie reçue. Redirection vers vos résultats…"
      : progress >= 60
        ? "Vérification côté serveur…"
        : progress >= 30
          ? "Envoi de votre copie…"
          : "Sauvegarde de vos réponses…";

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-4"
      role="status"
      aria-live="polite"
      aria-label="Soumission de votre copie en cours"
    >
      <div className="w-full max-w-sm rounded-2xl bg-white dark:bg-slate-900 p-6 shadow-2xl text-center space-y-4">
        {progress >= 100 ? (
          <CheckCircle className="w-12 h-12 mx-auto text-emerald-600" aria-hidden="true" />
        ) : (
          <Loader2 className="w-12 h-12 mx-auto text-brand animate-spin" aria-hidden="true" />
        )}
        <h2 className="text-lg font-bold text-slate-800 dark:text-slate-100">
          Envoi de votre copie…
        </h2>
        <Progress value={progress} className="h-3" aria-hidden="true" />
        <p className="font-mono text-2xl font-bold text-slate-800 dark:text-slate-100" aria-hidden="true">
          {progress}%
        </p>
        <p className="text-sm font-medium text-slate-600 dark:text-slate-300">
          {stepLabel}
        </p>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Ne fermez pas cette page pendant l’envoi.
        </p>
      </div>
    </div>
  );
});

function QuestionField({
  question,
  index,
  value,
  onChange,
}: {
  question: Question;
  index: number;
  value: string;
  onChange: (value: string) => void;
}) {
  // Garde absolue : même si des options historiques sont restées attachées à
  // une question OPEN, elle est rendue comme question rédactionnelle, jamais
  // comme QCM (#478).
  if (question.type === "OPEN") {
    const view: OpenQuestionView = {
      id: question.id,
      text: question.text,
      number: index + 1,
      order: question.order ?? index + 1,
      isRequired: question.isRequired !== false,
    };
    return <OpenQuestionField question={view} value={value} onChange={onChange} />;
  }

  if (isQcmQuestion(question)) {
    return (
      <fieldset id={`q-${question.id}`} tabIndex={-1} className="p-4 bg-slate-50 rounded-lg border border-slate-200 focus-visible:outline-2 focus-visible:outline-brand scroll-mt-24">
        <legend className="text-base font-medium text-slate-800 mb-4">
          <span className="font-semibold mr-2">Q{index + 1}.</span>
          {question.text}
          <RequiredMark required={question.isRequired} />
        </legend>
        <RadioGroup value={value} onValueChange={onChange} className="space-y-3">
          {question.options?.map((option: QuestionOption, idx: number) => (
            <div
              key={option.id}
              className="flex items-center space-x-3 p-4 border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors cursor-pointer"
              onClick={() => onChange(option.id)}
            >
              <RadioGroupItem value={option.id} id={`question-${question.id}-option-${option.id}`} />
              <Label htmlFor={`question-${question.id}-option-${option.id}`} className="flex-1 cursor-pointer text-sm text-slate-700">
                <span className="font-semibold mr-2">{String.fromCharCode(65 + idx)}.</span>
                {option.text}
              </Label>
            </div>
          ))}
        </RadioGroup>
      </fieldset>
    );
  }

  return (
    <fieldset id={`q-${question.id}`} tabIndex={-1} className="p-4 bg-slate-50 rounded-lg border border-slate-200 focus-visible:outline-2 focus-visible:outline-brand scroll-mt-24">
      <legend className="text-sm font-semibold text-slate-700 mb-3">
        Question {index + 1}
        <RequiredMark required={question.isRequired} />
      </legend>
      <p className="text-base text-slate-800 mb-4">{question.text}</p>
      <label htmlFor={`answer-${question.id}`} className="sr-only">Votre réponse à la question {index + 1}</label>
      <Textarea
        id={`answer-${question.id}`}
        aria-describedby={`answer-help-${question.id}`}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder="Rédigez votre réponse ici..."
        rows={5}
        className="resize-none"
        style={{ fontSize: "16px" }}
      />
      <p id={`answer-help-${question.id}`} className="text-xs text-app-muted mt-2 text-right">
        {value.length} caractères
      </p>
    </fieldset>
  );
}

function CaseStudyPart({
  part,
  answers,
  showSubject,
  onShowSubject,
  onAnswerChange,
}: {
  part: ExamPart;
  answers: Record<string, string>;
  showSubject: boolean;
  onShowSubject: () => void;
  onAnswerChange: (questionId: string, value: string) => void;
}) {
  const usesLegacyKey = part.questions.length === 0;
  const answerKey = usesLegacyKey ? "part3" : part.questions[0]?.id;
  const answerValue = answerKey ? answers[answerKey] || "" : "";

  if (!showSubject) {
    return (
      <div className="text-center py-10 sm:py-16 px-2">
        <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-full flex items-center justify-center mx-auto mb-4 bg-amber-500">
          <Eye className="w-8 h-8 sm:w-10 sm:h-10 text-white" />
        </div>
        <h3 className="text-lg sm:text-xl font-bold text-slate-800 mb-2">Prêt à découvrir le sujet ?</h3>
        <p className="text-sm text-slate-500 mb-6 max-w-sm mx-auto">
          Une fois le sujet affiché, vous rédigerez votre réponse directement dans la zone de texte. La sauvegarde est automatique.
        </p>
        <Button onClick={onShowSubject} size="lg" className="gap-2 w-full sm:w-auto h-12 sm:h-11 text-base sm:text-sm bg-amber-600">
          <Eye className="w-5 h-5" />
          Découvrir le sujet
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <details open className="group rounded-xl border border-slate-200 overflow-hidden">
        <summary className="cursor-pointer flex items-center justify-between p-3 sm:p-4 bg-slate-50 select-none list-none">
          <span className="flex items-center gap-2 font-bold text-slate-700 text-xs">
            <BookOpen className="w-4 h-4 text-amber-600" />
            Énoncé du sujet
          </span>
          <ChevronRight className="w-4 h-4 text-app-muted transition-transform group-open:rotate-90" />
        </summary>
        <div className="p-3 sm:p-4 bg-white border-t border-slate-100 space-y-3">
          <p className="text-sm sm:text-base text-slate-700 whitespace-pre-wrap leading-relaxed">{part.scenario || "Sujet non disponible"}</p>
          {part.questions.length > 0 && (
            <div className="space-y-2 pt-2 border-t border-slate-100">
              <p className="text-xs font-bold text-slate-500 flex items-center gap-1"><FileText className="w-3 h-3" /> Questions</p>
              {part.questions.map((q, idx) => (
                <div key={q.id} className="p-3 bg-blue-50 rounded-lg">
                  <p className="font-bold text-blue-900 text-xs mb-1">Q{idx + 1}</p>
                  <p className="text-slate-700 text-sm">{q.text}</p>
                </div>
              ))}
            </div>
          )}
        </div>
      </details>

      {usesLegacyKey ? (
        <fieldset className="space-y-2" id={`q-part3`} tabIndex={-1}>
          <legend className="sr-only">Composition de l’étude de cas</legend>
          <Label htmlFor={`case-${part.id}`} className="text-sm font-semibold text-slate-700">
            Votre réponse : <RequiredMark required />
          </Label>
          <Textarea
            id={`case-${part.id}`}
            value={answerValue}
            onChange={(e) => answerKey && onAnswerChange(answerKey, e.target.value)}
            placeholder="Rédigez votre composition ici. Structurez votre réponse en paragraphes..."
            className="resize-y leading-relaxed p-3 sm:p-4 min-h-[55dvh] sm:min-h-[50vh]"
            style={{ fontSize: "16px" }}
          />
          <p className="text-xs text-app-muted mt-2 text-right">{answerValue.length} caractères</p>
        </fieldset>
      ) : (
        <div className="space-y-6">
          {part.questions.map((question, idx) => (
            <QuestionField
              key={question.id}
              question={question}
              index={idx}
              value={answers[question.id] || ""}
              onChange={(value) => onAnswerChange(question.id, value)}
            />
          ))}
        </div>
      )}
    </div>
  );
}

function QcmQuestions({
  questions,
  answers,
  onAnswerChange,
  onNextPart,
  onSubmit,
  isLastPart,
  isSubmitting,
  focusQuestionId,
}: {
  questions: Question[];
  answers: Record<string, string>;
  onAnswerChange: (questionId: string, value: string) => void;
  onNextPart: () => void;
  onSubmit: () => void;
  isLastPart: boolean;
  isSubmitting: boolean;
  focusQuestionId?: string | null;
}) {
  const [currentQuestion, setCurrentQuestion] = useState(0);
  // Retour direct depuis le résumé : afficher la question manquante.
  useEffect(() => {
    if (!focusQuestionId) return;
    const idx = questions.findIndex((q) => q.id === focusQuestionId);
    if (idx >= 0) setCurrentQuestion(idx);
  }, [focusQuestionId, questions]);
  const question = questions[currentQuestion];
  if (!question) return null;

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <p className="text-sm font-medium text-slate-700">
          Question {currentQuestion + 1} sur {questions.length}
        </p>
        <Badge variant="outline">
          {questions.length > 0 ? Math.round((currentQuestion / questions.length) * 100) : 0}% complété
        </Badge>
      </div>

      <QuestionField
        question={question}
        index={currentQuestion}
        value={answers[question.id] || ""}
        onChange={(value) => onAnswerChange(question.id, value)}
      />

      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 pt-4 border-t">
        <Button
          variant="outline"
          onClick={() => setCurrentQuestion((prev) => Math.max(0, prev - 1))}
          disabled={currentQuestion === 0}
          className="gap-2 text-sm h-10"
        >
          <ChevronLeft className="w-4 h-4" />
          Précédent
        </Button>

        {currentQuestion < questions.length - 1 ? (
          <Button
            onClick={() => setCurrentQuestion((prev) => prev + 1)}
            className="gap-2 text-sm h-10"
          >
            Suivant
            <ChevronRight className="w-4 h-4" />
          </Button>
        ) : isLastPart ? (
          <Button
            onClick={onSubmit}
            disabled={isSubmitting}
            className="gap-2 shadow-lg shadow-emerald-200 text-sm h-10 bg-emerald-600"
          >
            <CheckCircle className="w-4 h-4" />
            {isSubmitting ? "Soumission…" : "Terminer l'examen"}
          </Button>
        ) : (
          <Button onClick={onNextPart} className="gap-2 text-sm h-10 bg-brand">
            Partie suivante
            <ChevronRight className="w-4 h-4" />
          </Button>
        )}
      </div>
    </div>
  );
}

function PartNavigation({
  currentPartIndex,
  totalParts,
  isSubmitting,
  onPrev,
  onNext,
  onSubmit,
}: {
  currentPartIndex: number;
  totalParts: number;
  isSubmitting: boolean;
  onPrev: () => void;
  onNext: () => void;
  onSubmit: () => void;
}) {
  return (
    <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 pt-6 mt-6 border-t">
      <Button
        variant="outline"
        onClick={onPrev}
        disabled={currentPartIndex === 0}
        className="gap-2 text-sm h-10"
      >
        <ChevronLeft className="w-4 h-4" />
        Partie précédente
      </Button>

      {currentPartIndex < totalParts - 1 ? (
        <Button onClick={onNext} className="gap-2 text-sm h-10 bg-brand">
          Partie suivante
          <ChevronRight className="w-4 h-4" />
        </Button>
      ) : (
        <Button
          onClick={onSubmit}
          disabled={isSubmitting}
          className="gap-2 shadow-lg shadow-emerald-200 text-sm h-10 bg-emerald-600"
        >
          <CheckCircle className="w-4 h-4" />
          {isSubmitting ? "Soumission…" : "Terminer l'examen"}
        </Button>
      )}
    </div>
  );
}
