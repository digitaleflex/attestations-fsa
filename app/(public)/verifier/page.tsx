"use client";

import React, { useState, useEffect, useRef, Suspense } from "react";
import { useForm } from "react-hook-form";
import { useSearchParams } from "next/navigation";
import { z } from "zod";
import { zodResolver } from "@hookform/resolvers/zod";
import {
  XCircle,
  Loader2,
  Search,
  Info,
  CheckCircle2,
  ShieldCheck,
  AlertTriangle,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { div as MotionDiv } from "framer-motion/client";
import { AnimatePresence } from "@/lib/framer-motion-client";
import Link from "next/link";

// Mêmes bornes que GET /api/verifier : un code plus court ou plus long serait
// refusé par l'API. Éviter l'aller-retour inutile et garder le même message.
const schema = z.object({
  code: z.string().min(5, "Veuillez entrer au moins 5 caractères").max(50, "Code trop long")
});

type FormData = z.infer<typeof schema>;

type AttestationStatus = "VALIDATED" | "CLAIMED" | "REJECTED" | "REVOKED";
type AttestationType = "FORMATION" | "STAGE" | "CERTIFICATION";

interface AttestationProof {
  revoked: boolean;
  reason?: string | null;
  sealed: boolean;
  valid: boolean;
  checkedAt: string;
  sealVersion?: number | null;
}

// #281 — la réponse publique est une WHITELIST stricte. Ce type doit refléter
// EXACTEMENT ce que la route publie aujourd'hui : `location` et `instructor`
// n'en font plus partie (retirés de la whitelist #281) et n'ont jamais été
// affichés ci-dessous. Les déclarer ici faisait croire à un contrat que
// l'API ne tient pas — et aurait autorisé un jour un `...result` capable
// de les republier.
//
// Le cuid interne `id` a été retiré de la whitelist : il n'est ni utile ni
// justifié pour un tiers. La mini-carte de vérification s'en passe (résultat
// rattaché au `code`), donc ce type ne le déclare plus — sans quoi il ferait
// croire que l'API le publie.
interface PublishedAttestation {
  code: string;
  fullName: string;
  type: AttestationType;
  status: Exclude<AttestationStatus, "REJECTED" | "REVOKED">;
  startDate: string;
  endDate: string;
  score: number;
  issuedAt: string;
  proof: AttestationProof;
  formation?: {
    name?: string;
    category?: string;
  } | null;
}

interface RevokedAttestation {
  code: string;
  // #299/#301 — une révocation publique porte désormais le statut `REVOKED`
  // (distinct de `REJECTED`, qui reste un refus d'émission). Les deux sont
  // affichés par la même carte « révoquée » : le tiers vérifie une révocation,
  // jamais un certificat valide.
  status: "REJECTED" | "REVOKED";
  proof: AttestationProof & { revoked: true };
}

type Attestation = PublishedAttestation | RevokedAttestation;

const TYPE_LABEL: Record<AttestationType, string> = {
  CERTIFICATION: "Certification",
  FORMATION: "Formation",
  STAGE: "Stage",
};

/**
 * Mini-carte de vérification (volontairement PAS le certificat complet).
 *
 * Un tiers qui saisit un code obtient uniquement : le verdict (valide /
 * révoquée / sceau invalide), le titulaire, le type de document, la
 * formation, la date d'émission et — pour une CERTIFICATION — le score.
 * Aucune donnée sensible (naissance, contact, identifiants internes), aucun
 * rendu intégral du document, aucun téléchargement du PDF depuis cette page.
 */
function VerificationMiniCard({ attestation }: { attestation: PublishedAttestation }) {
  const sealOk = attestation.proof.sealed && attestation.proof.valid;
  const verdict = !sealOk ? (
    { label: "Sceau invalide", tone: "amber" as const }
  ) : attestation.type === "CERTIFICATION" ? (
    { label: "Réussite", tone: "emerald" as const }
  ) : (
    { label: "Délivrée", tone: "emerald" as const }
  );
  const toneClasses =
    verdict.tone === "emerald"
      ? "bg-emerald-50 text-emerald-800 border-emerald-200"
      : "bg-amber-50 text-amber-800 border-amber-200";
  const Icon = !sealOk ? AlertTriangle : CheckCircle2;

  return (
    <div className="bg-white rounded-xl overflow-hidden border border-slate-200">
      <div className="flex items-center gap-3 px-5 py-4 border-b border-slate-200">
        <span className={`flex h-10 w-10 items-center justify-center rounded-xl border ${toneClasses}`}>
          <Icon className="h-5 w-5" aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="text-base font-bold text-slate-900">
            {!sealOk ? "Document à contrôler" : "Document valable"}
          </h2>
          <p className="font-mono text-xs text-slate-500 truncate">{attestation.code}</p>
        </div>
        <span className={`shrink-0 inline-flex items-center rounded-full border px-3 py-1 text-xs font-bold ${toneClasses}`}>
          {verdict.label}
        </span>
      </div>

      <dl className="px-5 py-4 space-y-3 text-sm">
        <div className="flex items-start justify-between gap-4">
          <dt className="font-semibold text-slate-500">Titulaire</dt>
          <dd className="font-bold text-slate-900 text-right">{attestation.fullName}</dd>
        </div>
        <div className="flex items-start justify-between gap-4">
          <dt className="font-semibold text-slate-500">Document</dt>
          <dd className="font-bold text-slate-900 text-right">{TYPE_LABEL[attestation.type]}</dd>
        </div>
        <div className="flex items-start justify-between gap-4">
          <dt className="font-semibold text-slate-500">Formation</dt>
          <dd className="font-bold text-slate-900 text-right">{attestation.formation?.name || "—"}</dd>
        </div>
        {attestation.type === "CERTIFICATION" && attestation.score > 0 && (
          <div className="flex items-start justify-between gap-4">
            <dt className="font-semibold text-slate-500">Score</dt>
            <dd className="font-bold text-slate-900 text-right">{attestation.score}/100</dd>
          </div>
        )}
        <div className="flex items-start justify-between gap-4">
          <dt className="font-semibold text-slate-500">Émise le</dt>
          <dd className="font-bold text-slate-900 text-right">
            {new Date(attestation.issuedAt).toLocaleDateString("fr-FR", { day: "2-digit", month: "long", year: "numeric" })}
          </dd>
        </div>
      </dl>

      <div className="px-5 py-3 border-t border-slate-200 bg-slate-50 flex items-center gap-2">
        <ShieldCheck className="h-4 w-4 shrink-0 text-slate-500" aria-hidden="true" />
        <p className="text-xs font-medium text-slate-500">
          {!sealOk
            ? "Sceau non reconnu : contactez la FSA avant de tenir compte de ce document."
            : `Sceau vérifié le ${new Date(attestation.proof.checkedAt).toLocaleDateString("fr-FR")} · v${attestation.proof.sealVersion ?? "?"}`}
        </p>
      </div>
    </div>
  );
}

function isRevokedAttestation(attestation: Attestation): attestation is RevokedAttestation {
  return "proof" in attestation && attestation.proof.revoked;
}

function VerifierContent() {
  const [result, setResult] = useState<Attestation | null>(null);
  const [error, setError] = useState("");
  const [isTechnicalError, setIsTechnicalError] = useState(false);
  const [loading, setLoading] = useState(false);
  const validationSummaryRef = useRef<HTMLDivElement>(null);
  const networkErrorRef = useRef<HTMLDivElement>(null);

  const searchParams = useSearchParams();
  const codeParam = searchParams ? searchParams.get("code") : null;

  const { register, handleSubmit, setValue, formState: { errors } } = useForm<FormData>({
    resolver: zodResolver(schema)
  });

  const onSubmit = async (data: FormData) => {
    if (loading) return;
    setLoading(true);
    setError("");
    setIsTechnicalError(false);
    setResult(null);
    try {
      const res = await fetch(`/api/verifier?code=${encodeURIComponent(data.code.trim())}`);
      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error || "Aucun certificat trouvé");
      }
      const { attestation }: { attestation: Attestation } = await res.json();
      setResult(attestation);
    } catch (e: any) {
      // La requête n'a jamais abouti (connexion coupée, service injoignable) :
      // c'est un état « vérification impossible », distinct du « code
      // introuvable » renvoyé par l'API.
      if (e instanceof TypeError) {
        setIsTechnicalError(true);
        setError("La vérification n’a pas pu aboutir. Vérifiez votre connexion puis réessayez.");
      } else {
        setError(e.message || "Une erreur est survenue");
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!codeParam) return;
    // Un lien entrant (QR code du PDF, message, favori) ne doit jamais
    // déclencher un appel avec un code que l'API refuserait : on applique la
    // même validation que pour la saisie manuelle avant auto-soumission.
    const parsed = schema.safeParse({ code: codeParam.trim() });
    if (!parsed.success) return;
    const code = parsed.data.code;
    setValue("code", code);
    void onSubmit({ code });
  }, [codeParam, setValue]);

  useEffect(() => {
    if (errors.code) validationSummaryRef.current?.focus();
  }, [errors.code]);

  useEffect(() => {
    if (error) networkErrorRef.current?.focus();
  }, [error]);

  const handleReset = () => {
    setResult(null);
    setError("");
    setIsTechnicalError(false);
    setValue("code", "");
  };

  return (
    <div className="min-h-dvh flex flex-col items-center justify-start bg-white relative overflow-hidden p-4 pt-10 md:p-8 md:pt-20 selection:bg-brand selection:text-white w-full font-sans">
      
      {/* Arrière-plan épuré */}
      <div className="fixed inset-0 z-0 pointer-events-none">
      </div>

      <div className="w-full max-w-4xl mx-auto z-10 space-y-8 relative">
        <AnimatePresence mode="wait">
          {!result && !error && !loading && (
            <MotionDiv
              key="search-view"
              initial={{ opacity: 0, y: 15 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -15 }}
              transition={{ duration: 0.4 }}
              className="space-y-8 text-center"
            >
              {/* Header */}
              <div className="space-y-3">
                <h1 className="text-3xl sm:text-4xl font-bold text-brand-ink tracking-tight">
                  Vérifier une attestation
                </h1>
                <p className="text-brand-muted text-sm md:text-base max-w-md mx-auto">
                  Entrez le code officiel imprimé sur l&apos;attestation pour vérifier son authenticité.
                </p>
              </div>

              {/* Formulaire de recherche minimaliste */}
              <div className="relative w-full max-w-xl mx-auto">
                <div className={`bg-white rounded-2xl border p-1.5 shadow-md focus-within:ring-4 transition-all duration-300 ${errors.code ? "border-rose-500 focus-within:ring-rose-100" : "border-brand-line focus-within:border-brand focus-within:ring-brand/10"}`}>
                  <label htmlFor="verification-code" className="sr-only">Code de l’attestation</label>
                  <form onSubmit={handleSubmit(onSubmit)} className="flex items-center gap-2" aria-busy={loading}>
                    <div className="relative flex-1 flex items-center">
                      <Search aria-hidden="true" className="w-5 h-5 text-brand-muted absolute left-4" />
                      <input
                        {...register("code")}
                        id="verification-code"
                        type="text"
                        placeholder="FSA-2026-…"
                        className="w-full h-12 pl-12 pr-4 bg-transparent border-none rounded-lg text-base font-bold text-brand-ink placeholder:text-brand-muted placeholder:font-normal placeholder:tracking-normal focus:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2"
                        autoComplete="off"
                        disabled={loading}
                        aria-invalid={Boolean(errors.code)}
                        aria-describedby={errors.code ? "verification-code-error" : undefined}
                      />
                    </div>
                    <Button 
                      disabled={loading}
                      type="submit"
                      className="h-11 px-6 rounded-xl bg-brand hover:bg-brand-dark text-white font-bold text-sm transition-all duration-300 shrink-0"
                    >
                      Vérifier
                    </Button>
                  </form>
                </div>

                {errors.code && (
                  <div className="text-left mt-3 space-y-2">
                    <div
                      ref={validationSummaryRef}
                      role="alert"
                      tabIndex={-1}
                      className="rounded-xl border border-rose-300 bg-rose-50 p-3 text-sm font-semibold text-rose-900 focus:outline-none focus:ring-2 focus:ring-rose-600 focus:ring-offset-2"
                    >
                      Le code saisi contient une erreur : {errors.code.message}
                    </div>
                    <p id="verification-code-error" className="sr-only">{errors.code.message}</p>
                  </div>
                )}

                {/* Exemples de format discrets
                    Un SEUL mode de saisie existe : le code FSA complet.
                    `/api/verifier` compare le paramètre `code` par ÉGALITÉ
                    stricte depuis le début (`code: { equals: validCode }`) :
                    aucun fragment, aucun « hash final » n'a jamais été accepté.
                    L'exemple suit la forme réellement émise par
                    `lib/attestations/issue.ts` — `FSA-<année>-M<mois>-<séquence
                    sur 5 chiffres>-<5 caractères>` (REFERENCE_CODE_PATTERN). */}
                <div className="mt-4 flex flex-col items-center gap-1.5 text-xs text-brand-muted font-medium">
                  <span className="flex items-center gap-1">
                    <Info className="w-3.5 h-3.5 text-brand" />
                    Format standard : FSA-2026-M01-00042-f0f9a
                  </span>
                </div>

                {/* Ce que la vérification confirme — et ne confirme pas (#343) */}
                <div className="mx-auto mt-6 max-w-xl rounded-2xl border border-brand-line bg-white p-5 text-left">
                  <p className="text-xs font-bold text-brand-muted">
                    Ce que la vérification confirme
                  </p>
                  <p className="mt-2 text-sm font-medium leading-relaxed text-brand-ink">
                    Le code correspond à une attestation émise par la FSA et
                    indique si elle est toujours valable.
                  </p>
                  <p className="mt-3 text-xs font-bold text-brand-muted">
                    Ce qu’elle ne confirme pas
                  </p>
                  <p className="mt-2 text-sm font-medium leading-relaxed text-brand-ink">
                    Ni l’identité de la personne qui présente le document, ni
                    le détail du parcours suivi.
                  </p>
                </div>
              </div>
            </MotionDiv>
          )}

          {loading && (
            <MotionDiv
              key="loading-view"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="flex flex-col items-center justify-center py-20 space-y-4"
              role="status"
              aria-live="polite"
              aria-busy="true"
            >
              <Loader2 aria-hidden="true" className="w-8 h-8 animate-spin text-brand" />
              <p className="text-sm font-semibold text-brand-muted">Vérification en cours...</p>
            </MotionDiv>
          )}

          {result && !loading && (
            <MotionDiv
              key="result-view"
              initial={{ opacity: 0, y: 15 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -15 }}
              transition={{ duration: 0.4 }}
              className="space-y-6 w-full max-w-4xl mx-auto"
            >
              {/* Bouton retour */}
              <div className="flex justify-start">
                <button
                  onClick={handleReset}
                  className="flex items-center gap-2 px-4 py-2 text-xs font-bold text-brand-muted hover:text-brand-ink bg-white border border-brand-line rounded-xl shadow-md transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 active:scale-95"
                >
                  ← Vérifier un autre code
                </button>
              </div>

              {isRevokedAttestation(result) ? (
                <div className="bg-white rounded-xl border border-rose-200 p-8 text-center space-y-3">
                  <XCircle className="w-12 h-12 text-rose-500 mx-auto" />
                  <h2 className="text-xl font-bold text-brand-ink">Attestation révoquée</h2>
                  <p className="text-sm text-brand-muted">
                    {result.proof.reason || "Cette attestation n'est plus valable."}
                  </p>
                  <p className="text-xs font-mono text-brand-muted">{result.code}</p>
                </div>
              ) : (
                <VerificationMiniCard attestation={result} />
              )}
            </MotionDiv>
          )}

          {error && !loading && (
            <MotionDiv
              key="error-view"
              initial={{ opacity: 0, scale: 0.98 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0 }}
              ref={networkErrorRef}
              role="alert"
              tabIndex={-1}
              className="w-full max-w-md mx-auto bg-white border border-rose-300 rounded-2xl p-8 text-center space-y-6 shadow-md focus:outline-none focus:ring-2 focus:ring-rose-600 focus:ring-offset-2"
            >
              <div className="w-14 h-14 rounded-full bg-rose-50 border border-rose-100 text-rose-500 flex items-center justify-center mx-auto">
                <XCircle className="w-7 h-7" />
              </div>
              
              <div className="space-y-2">
                <h3 className="text-lg font-bold text-brand-ink">
                  {isTechnicalError ? "Vérification impossible" : "Aucun certificat trouvé"}
                </h3>
                <p className="text-brand-muted text-sm leading-relaxed">
                  {error || "Le code saisi ne correspond à aucune attestation enregistrée. Veuillez vérifier l’exactitude des caractères saisis."}
                </p>
              </div>

              <div className="flex flex-col items-center gap-3 pt-2">
                <button
                  onClick={handleReset}
                  className="px-5 py-2.5 bg-brand hover:bg-brand-dark text-white rounded-xl font-semibold text-xs transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 active:scale-95"
                >
                  Réessayer
                </button>
                <Link
                  href="/contact"
                  className="text-xs font-bold text-brand-muted underline-offset-4 transition hover:text-brand hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2"
                >
                  Contacter le support
                </Link>
              </div>
            </MotionDiv>
          )}
        </AnimatePresence>

        {/* Footer */}
        {!loading && (
          <div className="text-center pt-10 text-xs text-brand-muted font-semibold space-y-1">
            <p>Ferme Agro-Piscicole Cité St André</p>
            <p className="font-normal text-brand-muted">Données chiffrées & certifiées</p>
          </div>
        )}
      </div>
    </div>
  );
}

export default function VerifierPage() {
  return (
    <Suspense fallback={<div className="min-h-screen flex flex-col items-center justify-center gap-3" role="status" aria-live="polite" aria-busy="true"><Loader2 aria-hidden="true" className="w-12 h-12 animate-spin text-brand" /><p className="text-sm font-semibold text-brand-muted">Chargement du vérificateur…</p></div>}>
      <VerifierContent />
    </Suspense>
  );
}
