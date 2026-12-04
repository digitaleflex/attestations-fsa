// Hub unique d'émission/révision/révocation des attestations de certification.
import { prisma } from "@/lib/prisma";
import { createNotification } from "@/lib/notifications";
import { requestAttestationCode } from "@/lib/attestations/emit";
import { resolveMention, isPassed } from "@/lib/exams/scoring";
import {
  CERTIFICATE_SEAL_VERSION,
  getSealSecret,
  reportSealDisabledIfProduction,
  sealCertificate,
  type CertificateSealPayload,
} from "@/lib/crypto/seal";
import {
  generateOfficialPdf,
  type CanonicalPdfGenerator,
} from "@/lib/attestations/pdf";
import type { AttestationStatus } from "@prisma/client";
import type { StorageDriver } from "@/lib/storage";
import {
  reasonFromIssueMessage,
  type AttestationIssueResult,
} from "@/lib/attestations/issue-codes";

export interface IssueAttestationOptions {
  generator?: CanonicalPdfGenerator;
  storage?: StorageDriver;
  now?: Date;
  /** Origine publique gravée dans le QR du PDF (défaut : NEXT_PUBLIC_APP_URL). */
  appUrl?: string;
}

type SessionForIssue = {
  id: string;
  userId: string;
  status: string;
  type: "OFFICIAL" | "MOCK";
  finalScore: number;
  internshipScore: number;
  startedAt: Date;
  submittedAt: Date | null;
  exam: {
    type: "OFFICIAL" | "MOCK";
    passingScore: number;
    internshipEnabled: boolean | null;
    formationId: string | null;
    formation: { name: string } | null;
  };
  candidate: {
    name: string | null;
    email: string | null;
    gender: "M" | "F" | null;
    birthDate: Date | null;
    birthPlace: string | null;
  };
};

type SnapshotValues = Pick<CertificateSealPayload, "code" | "endDate" | "fullName"> & {
  status?: string;
  issuedAt?: Date;
  certificationScore?: number | null;
  certificationMention?: string | null;
  stageScore?: number | null;
  pdfKey?: string | null;
  pdfHash?: string | null;
  pdfVersion?: number | null;
  pdfGeneratedAt?: Date | null;
};

function snapshot(
  session: SessionForIssue,
  formation: { id: string; name: string },
  values: SnapshotValues,
): CertificateSealPayload {
  return {
    sealVersion: CERTIFICATE_SEAL_VERSION,
    code: values.code,
    type: "CERTIFICATION",
    status: values.status ?? "VALIDATED",
    sessionId: session.id,
    userId: session.userId,
    formationId: formation.id,
    formationName: formation.name,
    fullName: values.fullName,
    email: session.candidate.email ?? null,
    gender: session.candidate.gender ?? null,
    birthDate: session.candidate.birthDate,
    birthPlace: session.candidate.birthPlace,
    startDate: session.startedAt,
    endDate: values.endDate,
    issuedAt: values.issuedAt ?? new Date(),
    location: "En ligne (Plateforme FSA)",
    instructor: "Direction Technique FSA",
    issuingCompany: "FSA - Ferme Agro-Piscicole Cité St André",
    certificationHours: null,
    certificationMention: values.certificationMention ?? null,
    certificationObservations: null,
    certificationScore: values.certificationScore ?? null,
    stageHours: null,
    stageObservations: null,
    stageScore: values.stageScore ?? null,
    pdfKey: values.pdfKey ?? null,
    pdfHash: values.pdfHash ?? null,
    pdfVersion: values.pdfVersion ?? null,
    pdfGeneratedAt: values.pdfGeneratedAt ?? null,
  };
}

export async function issueExamAttestation(
  sessionId: string,
  options: IssueAttestationOptions = {},
): Promise<AttestationIssueResult> {
  try {
    // #258 : une CERTIFICATION est toujours liée à la session qui l'a émise.
    // La contrainte SQL (`Attestation_certification_session_required`, NOT VALID
    // pour les ~40 lignes historiques) reste la défense finale ; ce garde-fou
    // évite d'atteindre la base avec une session vide.
    if (!sessionId?.trim()) {
      return {
        created: false,
        error: "Émission bloquée : session d'examen obligatoire.",
        reason: "NOT_ELIGIBLE",
      };
    }
    const session = (await prisma.examSession.findUnique({
      where: { id: sessionId },
      include: {
        exam: { include: { formation: { select: { name: true } } } },
        candidate: true,
      },
    })) as unknown as SessionForIssue | null;

    if (!session) {
      return { created: false, error: "Session non trouvée", reason: "NOT_ELIGIBLE" };
    }
    if (session.exam.type === "MOCK" || session.type === "MOCK") {
      return {
        created: false,
        error: "Émission interdite pour une session MOCK.",
        reason: "NOT_ELIGIBLE",
      };
    }
    if (!session.submittedAt || session.status !== "GRADED") {
      return {
        created: false,
        error: "Émission interdite : la session doit être soumise et GRADED.",
        reason: "NOT_ELIGIBLE",
      };
    }
    // Décision produit : l'identité vérifiée n'est plus exigée pour PASSER
    // les épreuves, mais pour RECEVOIR l'attestation. Le candidat passe
    // sans stress ; le document n'est émis qu'après vérification (l'admin
    // déclenche le rattrapage à la vérification manuelle).
    if ((session.candidate as { identityStatus?: string | null })?.identityStatus !== "VERIFIED") {
      return {
        created: false,
        error: "IDENTITY_NOT_VERIFIED : vérifiez votre identité (profil) pour recevoir votre attestation.",
        reason: "IDENTITY_NOT_VERIFIED",
      };
    }

    const finalScore = session.finalScore;
    // Note de stage : uniquement si l'examen l'attribue, sinon 0 (masquée partout).
    const internshipScore = session.exam.internshipEnabled ? session.internshipScore : 0;
    const passed = isPassed(finalScore, session.exam.passingScore);

    let formationId = session.exam.formationId;
    let formationName = session.exam.formation?.name ?? null;
    if (!formationId) {
      const defaultFormation = await prisma.formation.findFirst();
      formationId = defaultFormation?.id ?? null;
      formationName = defaultFormation?.name ?? null;
    }
    if (!formationId || !formationName) {
      return {
        created: false,
        error: "Émission impossible : Aucune formation n'est définie.",
        reason: "FORMATION_MISSING",
      };
    }
    if (!getSealSecret()) {
      reportSealDisabledIfProduction();
      return {
        created: false,
        error: "Émission bloquée : clé de scellement indisponible.",
        reason: "SEAL_KEY_MISSING",
      };
    }

    // #302 — Refuser d'émettre si l'identité est incomplète.
    // Un document officiel ne doit jamais porter de PII fictives.
    const candidateName = session.candidate.name?.trim();
    const candidateBirthDate = session.candidate.birthDate;
    const candidateBirthPlace = session.candidate.birthPlace?.trim();
    if (!candidateName || !candidateBirthDate || !candidateBirthPlace) {
      return {
        created: false,
        error: "Identité incomplète : nom, date et lieu de naissance sont requis pour émettre un document officiel.",
        reason: "IDENTITY_INCOMPLETE",
      };
    }

    // F4 : ne jamais réécrire une ligne soft-deletée. Le `@@unique([sessionId])`
    // interdit de toute façon une création : refuser explicitement plutôt que
    // de réanimer une attestation invisible du vérificateur.
    const existing = await prisma.attestation.findFirst({
      where: { sessionId: session.id, type: "CERTIFICATION", deletedAt: null },
    });
    if (!existing) {
      const deleted = await prisma.attestation.findFirst({
        where: { sessionId: session.id, type: "CERTIFICATION", deletedAt: { not: null } },
        select: { id: true },
      });
      if (deleted) {
        return {
          created: false,
          error: "Réémission refusée : attestation supprimée.",
          reason: "REISSUE_REFUSED",
        };
      }
    }
    const endDate = session.submittedAt;
    const mention = resolveMention(finalScore);

    if (existing) {
      // F3 : une attestation récupérée ou révoquée n'est pas réémettable —
      // la réémission était destructive (statut, PDF et sceau écrasés).
      if (existing.status === "CLAIMED" || existing.status === "REVOKED") {
        return {
          created: false,
          code: existing.code,
          skipped: true,
          error: "Réémission refusée : attestation récupérée ou révoquée.",
          reason: "REISSUE_REFUSED",
        };
      }
      const unchanged =
        existing.certificationScore === finalScore &&
        existing.stageScore === internshipScore &&
        existing.certificationMention === mention &&
        existing.status === (passed ? "VALIDATED" : "REJECTED");
      if (unchanged) {
        return { created: false, code: existing.code, reason: "ALREADY_VALID" };
      }
      // Un simple changement de score sur une ligne déjà VALIDATED n'est pas
      // une nouvelle mise à disposition : aucun nouvel e-mail de disponibilité.
      const wasValidated = existing.status === "VALIDATED";

      // Une révocation ne dépend pas du générateur PDF : le statut et le sceau
      // sont immédiatement cohérents, sans rendre un ancien PDF valide.
      let proof = {
        pdfKey: existing.pdfKey,
        pdfHash: existing.pdfHash,
        pdfVersion: existing.pdfVersion,
        pdfGeneratedAt: existing.pdfGeneratedAt,
      };
      if (passed) {
        proof = await generateOfficialPdf(
          snapshot(session, { id: formationId, name: formationName }, {
            code: existing.code,
            fullName: candidateName,
            status: "VALIDATED",
            endDate,
            certificationScore: finalScore,
            certificationMention: mention,
            stageScore: internshipScore,
          }),
          existing.pdfVersion,
          options,
        );
      }
      const payload = snapshot(session, { id: formationId, name: formationName }, {
        code: existing.code,
        fullName: candidateName,
        status: passed ? "VALIDATED" : "REJECTED",
        issuedAt: existing.issuedAt,
        endDate,
        certificationScore: finalScore,
        certificationMention: mention,
        stageScore: internshipScore,
        ...proof,
      });
      const seal = sealCertificate(payload, undefined, options.now);
      if (!seal) {
        return {
          created: false,
          error: "Émission bloquée : clé de scellement indisponible.",
          reason: "SEAL_KEY_MISSING",
        };
      }

      await prisma.attestation.update({
        where: { id: existing.id },
        data: {
          certificationScore: finalScore,
          stageScore: internshipScore,
          certificationMention: mention,
          status: (passed ? "VALIDATED" : "REJECTED") as AttestationStatus,
          endDate,
          ...proof,
          ...(passed ? { pdfUrl: null } : {}),
          sealHash: seal.sealHash,
          sealedAt: seal.sealedAt,
          sealVersion: seal.sealVersion,
        },
      });
      // Notification uniquement sur un passage EFFECTIF en VALIDATED
      // (ex. REJECTED/PENDING → VALIDATED). `createNotification` attrape ses
      // propres erreurs : l'émission ne dépend jamais de la notification.
      let notified = false;
      if (passed && !wasValidated) {
        const notification = await createNotification({
          userId: session.userId,
          type: "ATTESTATION_VALIDATED",
          title: "Attestation disponible",
          message: "Votre attestation est disponible dans votre espace candidat.",
          link: `/attestations/${existing.id}`,
          metadata: { code: existing.code },
        });
        notified = notification !== null;
      }
      return passed
        ? { created: false, updated: true, code: existing.code, notified, reason: "UPDATED" }
        : { created: false, revoked: true, code: existing.code, reason: "REVOKED" };
    }

    if (!passed) return { created: false, reason: "NOT_PASSED" };

    const now = options.now ?? new Date();
    // Code : compteur unique + garde anti-collision (voie d'émission unique,
    // `lib/attestations/emit.ts` — même compteur que la voie manuelle).
    const { code } = await requestAttestationCode(prisma, { now });
    const fullName = candidateName;
    const initial = snapshot(session, { id: formationId, name: formationName }, {
      code,
      status: "VALIDATED",
      endDate,
      fullName,
      certificationScore: finalScore,
      certificationMention: mention,
      stageScore: internshipScore,
      issuedAt: now,
    });
    const proof = await generateOfficialPdf(initial, null, options);
    const payload = snapshot(session, { id: formationId, name: formationName }, {
      code,
      status: "VALIDATED",
      endDate,
      fullName,
      certificationScore: finalScore,
      certificationMention: mention,
      stageScore: internshipScore,
      issuedAt: now,
      ...proof,
    });
    const seal = sealCertificate(payload, undefined, options.now);
    if (!seal) return { created: false, error: "Émission bloquée : clé de scellement indisponible." };

    const created = await prisma.attestation.create({
      data: {
        code,
        fullName,
        // `issuedAt` est ÉCRIT explicitement, pas laissé au `@default(now())` de
        // Prisma : le sceau ci-dessus porte `now`, et une preuve qui diverge de
        // la ligne persistée se recalcule en « empreinte incohérente » — le
        // vérificateur public et le téléchargement du PDF le refuseraient.
        issuedAt: now,
        email: session.candidate.email,
        gender: session.candidate.gender,
        birthDate: candidateBirthDate,
        birthPlace: candidateBirthPlace,
        formationId,
        type: "CERTIFICATION",
        status: "VALIDATED",
        startDate: session.startedAt,
        endDate,
        location: "En ligne (Plateforme FSA)",
        userId: session.userId,
        sessionId,
        instructor: "Direction Technique FSA",
        issuingCompany: "FSA - Ferme Agro-Piscicole Cité St André",
        certificationScore: finalScore,
        stageScore: internshipScore,
        certificationMention: mention,
        ...proof,
        sealHash: seal.sealHash,
        sealedAt: seal.sealedAt,
        sealVersion: seal.sealVersion,
      },
    });
    // `createNotification` absorbe ses propres erreurs : une panne de
    // notification ne doit pas invalider une attestation déjà scellée.
    const notification = await createNotification({
      userId: session.userId,
      type: "ATTESTATION_VALIDATED",
      title: "Attestation disponible",
      message: "Votre attestation est disponible dans votre espace candidat.",
      link: `/attestations/${created.id}`,
      // Le code FSA ne doit jamais transiter par une notification : celle-ci
      // reste lisible même quand la délibération n'est pas encore publiée.
      metadata: { attestationId: created.id },
    });
    return { created: true, code, notified: notification !== null, reason: "ISSUED" };
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "Erreur inconnue lors de la génération";
    // Détail complet en journal serveur uniquement (#476) : le résultat ne
    // porte qu'une raison stable, jamais ce message (chemins, clés, PII).
    console.error("[ISSUE_ATTESTATION_ERROR]", message);
    // `name` plutôt qu'`instanceof` : les tests (et certains bundlers)
    // remplacent le module PDF par un mock qui n'expose pas la classe.
    const name = error instanceof Error ? error.name : "";
    const reason =
      name === "OfficialPdfUnavailableError"
        ? "PDF_GENERATION_FAILED"
        : name === "StorageConfigError"
          ? "PDF_STORAGE_FAILED"
          : reasonFromIssueMessage(`${name} ${message}`);
    return { created: false, error: message, reason };
  }
}
