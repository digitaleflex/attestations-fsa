import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { getAdminUser } from '@/lib/auth';
import { getSealSecret, reportSealDisabledIfProduction, sealCertificate } from '@/lib/crypto/seal';
import { sanitizeInput } from '@/lib/sanitization';
import { createAuditLog } from '@/lib/audit';
import { z } from 'zod';
import {
  ATTESTATION_DUPLICATE,
  DUPLICATE_FORCE_REASON_MIN_LENGTH,
  findDuplicateAttestation,
  isFormationReferenceError,
  requestAttestationCode,
  resolveFormation,
} from '@/lib/attestations/emit';

// Schéma de validation pour la création d'une attestation
const AttestationSchema = z.object({
  fullName: z.string().min(1, 'Le nom complet est requis.'),
  email: z.string().email('Adresse e-mail invalide.').optional().or(z.literal('')),
  gender: z.enum(['M', 'F']).optional(),
  birthDate: z.string().min(1, 'La date de naissance est requise.'),
  birthPlace: z.string().min(1, 'Le lieu de naissance est requis.'),
  formation: z.string().min(1, 'La formation est requise.'),
  startDate: z.string().min(1, 'La date de début est requise.'),
  endDate: z.string().min(1, 'La date de fin est requise.'),
  location: z.string().min(1, 'Le lieu est requis.'),
  instructor: z.string().min(1, 'Le formateur est requis.'),
  issuingCompany: z.string().min(1, 'La société émettrice est requise.'),
  type: z.enum(['FORMATION', 'STAGE', 'CERTIFICATION'], { error: 'Le type est requis.' }),

  // Champs spécifiques pour STAGE
  stageHours: z.number().min(1).max(2000).optional(),
  stageScore: z.number().min(0).max(100).optional(),
  stageObservations: z.string().max(1000).optional(),

  // Champs spécifiques pour CERTIFICATION
  certificationMention: z.enum(['PASSABLE', 'ASSEZ_BIEN', 'BIEN', 'TRES_BIEN', 'EXCELLENCE']).optional(),
  certificationScore: z.number().min(0).max(100).optional(),
  certificationHours: z.number().min(1).max(2000).optional(),
  certificationObservations: z.string().max(1000).optional(),

  // #319 — Une formation doit être référencée ou créée avec catégorie + description.
  category: z.string().min(1, 'La catégorie est requise pour une nouvelle formation.').optional(),
  description: z.string().min(1, 'La description est requise pour une nouvelle formation.').optional(),

  // Doublon : refusé en 409 sauf réémission forcée avec motif audité.
  forceDuplicate: z.boolean().optional(),
  duplicateReason: z.string().max(500).optional(),
});

export async function GET(request: Request) {
  try {
    const adminUser = await getAdminUser(request);
    if (!adminUser) {
      return NextResponse.json({ error: 'Non autorisé' }, { status: 401 });
    }
  } catch (authError) {
    console.error('[GET /api/attestations] Auth error:', authError);
    return NextResponse.json({ error: 'Erreur d\'authentification' }, { status: 500 });
  }

  try {
    const url = new URL(request.url);
    const status = url.searchParams.get('status');
    const type = url.searchParams.get('type');
    const countOnly = url.searchParams.get('count') === '1';
    const limit = url.searchParams.get('limit') ? parseInt(url.searchParams.get('limit')!) : undefined;
    const order = url.searchParams.get('order') === 'asc' ? 'asc' : 'desc';
    const offset = url.searchParams.get('offset') ? parseInt(url.searchParams.get('offset')!) : 0;
    const search = url.searchParams.get('search') || '';

    // Filtre dynamique
    // Filtre dynamique
    const where: Record<string, unknown> = {};
    if (status) where.status = status;
    if (type) where.type = type;
    if (search) {
      where.OR = [
        { fullName: { contains: search, mode: 'insensitive' } },
        { code: { contains: search, mode: 'insensitive' } },
        { type: { contains: search, mode: 'insensitive' } },
        { formation: { name: { contains: search, mode: 'insensitive' } } },
      ];
    }

    if (countOnly) {
      const count = await prisma.attestation.count({ where });
      return NextResponse.json({ count });
    }

    const attestations = await prisma.attestation.findMany({
      where: where as import('@prisma/client').Prisma.AttestationWhereInput,
      orderBy: { issuedAt: (order === 'asc' ? 'asc' : 'desc') as 'asc' | 'desc' },
      include: { 
        formation: { select: { name: true } },
      },
      ...(limit ? { take: limit } : {}),
      skip: offset,
    });
    return NextResponse.json(attestations);
  } catch (error) {
    // #321 — jamais de détail Prisma au client : log serveur, message générique.
    console.error('[GET /api/attestations] Error:', error);
    return NextResponse.json(
      { error: 'Erreur lors de la récupération des attestations' },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  const adminUser = await getAdminUser(request);
  if (!adminUser) {
    return NextResponse.json({ error: 'Non autorisé' }, { status: 401 });
  }
  try {
    const body = await request.json()
    const parse = AttestationSchema.safeParse(body)
    if (!parse.success) {
      return NextResponse.json({ message: 'Entrée invalide', details: parse.error.issues }, { status: 400 })
    }
    const {
      fullName, email, gender, birthDate, birthPlace, formation, startDate, endDate, location, instructor, issuingCompany, type,
      stageHours, stageScore, stageObservations,
      certificationScore, certificationMention, certificationHours
    } = parse.data

    // #322 — Refuser les champs non persistés. `certificationHoursExempted`
    // n'existe pas dans le schéma Prisma : accepter ce champ permettrait à
    // un client de croire qu'une exemption est enregistrée alors qu'elle
    // serait silencieusement ignorée.
    if (body && typeof body === 'object' && 'certificationHoursExempted' in body) {
      return NextResponse.json(
        { message: 'Champ non persisté: certificationHoursExempted' },
        { status: 400 }
      )
    }

    // #322 — Invariants par type à la création : une CERTIFICATION requiert
    // score + mention + heures ; un STAGE requiert les heures.
    if (type === 'CERTIFICATION') {
      const missing: string[] = [];
      if (certificationScore === undefined) missing.push('certificationScore');
      if (certificationMention === undefined) missing.push('certificationMention');
      if (certificationHours === undefined) missing.push('certificationHours');
      if (missing.length > 0) {
        return NextResponse.json(
          { message: `Champs requis pour CERTIFICATION: ${missing.join(', ')}` },
          { status: 400 }
        )
      }
    }
    if (type === 'STAGE' && stageHours === undefined) {
      return NextResponse.json(
        { message: 'Champ requis pour STAGE: stageHours' },
        { status: 400 }
      )
    }

    // Les certifications officielles ne peuvent être arbitraires : elles sont
    // exclusivement émises par le hub d'examen lié à une session GRADED.
    if (type === 'CERTIFICATION') {
      return NextResponse.json({
        message: 'Une certification doit être émise depuis une session OFFICIAL soumise et GRADED.',
      }, { status: 422 });
    }

    // #288 — Garde duco : le scellement est OBLIGATOIRE, y compris en dev.
    // Sans clé, on refuse l'émission AVANT toute écriture : l'écriture
    // conditionnelle du sceau créait une ligne non scellée en silence.
    // Même refus dur que le hub d'émission des certifications
    // (`lib/attestations/issue.ts:150-153`) ; statut aligné sur la mutation
    // de cycle de vie (`app/api/attestations/[id]/route.ts:231`).
    if (!getSealSecret()) {
      reportSealDisabledIfProduction();
      return NextResponse.json({ message: 'Émission bloquée : clé de scellement indisponible.' }, { status: 503 });
    }

    // #319 — Résolution unique (référence insensible casse/accents ou
    // création contrôlée) : voir `lib/attestations/emit.ts`. Une formation
    // inconnue sans catégorie + description est refusée ici comme en PATCH.
    let formationRecord: { id: string; name: string };
    try {
      const resolved = await resolveFormation(prisma, {
        name: formation,
        category: parse.data.category,
        description: parse.data.description,
      });
      formationRecord = { id: resolved.id, name: resolved.name };
      if (resolved.created) {
        // Journaliser la création de la formation
        await createAuditLog({
          userId: adminUser.id,
          action: 'RESOURCE_CREATED',
          resource: 'FORMATION',
          resourceId: formationRecord.id,
          newValue: { name: formationRecord.name, category: parse.data.category },
        });
      }
    } catch (error) {
      if (isFormationReferenceError(error)) {
        return NextResponse.json({ message: error.message }, { status: 400 });
      }
      throw error;
    }
    const formationId = formationRecord.id

    // Anti-doublons : même titulaire + naissance + lieu + formation + type,
    // sur un document encore opposable. Refusé en 409 avec le code existant,
    // sauf réémission forcée avec motif (longueur alignée sur le cycle de vie).
    const duplicate = await findDuplicateAttestation(prisma, {
      fullName,
      birthDate: new Date(birthDate),
      birthPlace,
      formationId,
      type,
    });
    if (duplicate && parse.data.forceDuplicate !== true) {
      return NextResponse.json(
        {
          message: 'Un document opposable existe déjà pour ce titulaire, cette formation et ce type.',
          code: ATTESTATION_DUPLICATE,
          duplicateCode: duplicate.code,
        },
        { status: 409 },
      );
    }
    if (
      duplicate &&
      (parse.data.duplicateReason?.trim().length ?? 0) < DUPLICATE_FORCE_REASON_MIN_LENGTH
    ) {
      return NextResponse.json(
        {
          message: `Réémission forcée : motif d'au moins ${DUPLICATE_FORCE_REASON_MIN_LENGTH} caractères requis (duplicateReason).`,
          code: ATTESTATION_DUPLICATE,
          duplicateCode: duplicate.code,
        },
        { status: 400 },
      );
    }

    // Code d'attestation : compteur unique + garde anti-collision avec les
    // codes FSA personnels (voie d'émission unique, `lib/attestations/emit.ts`).
    // Consommé APRÈS les gardes : un refus ne crée pas de trou de numérotation.
    const now = new Date()
    const { code } = await requestAttestationCode(prisma, { now });

    console.log('[POST /api/attestations] Creating record with code:', code);

    // Préparation des données
    const attestationData: Record<string, unknown> = {
      code,
      fullName: sanitizeInput(fullName),
      email: email ? email.trim().toLowerCase() : null,
      gender,
      birthDate: new Date(birthDate),
      birthPlace: sanitizeInput(birthPlace),
      formationId,
      startDate: new Date(startDate),
      endDate: new Date(endDate),
      location: sanitizeInput(location),
      instructor: sanitizeInput(instructor),
      issuingCompany: sanitizeInput(issuingCompany),
      type,
      status: 'PENDING',
    };

    // Ajouter les champs spécifiques selon le type
    if (type === 'STAGE') {
      attestationData.stageHours = stageHours;
      attestationData.stageScore = stageScore;
      attestationData.stageObservations = stageObservations ? sanitizeInput(stageObservations) : stageObservations;
    }

    // Scellement HMAC-SHA256 (#155) : empreinte des données gravées.
    // #300 — bascule v2 : le snapshot inclut désormais tous les champs.
    const seal = sealCertificate({
      code,
      fullName,
      type,
      status: 'PENDING',
      formationId,
      formationName: formationRecord.name,
      email: email || null,
      gender: gender ?? null,
      birthDate: birthDate ? new Date(birthDate) : null,
      birthPlace: birthPlace || null,
      startDate: new Date(startDate),
      endDate: new Date(endDate),
      location,
      instructor,
      issuingCompany,
      // Les champs certification sont toujours inclus (null si non applicable).
      certificationScore: 'certificationScore' in parse.data ? (parse.data as any).certificationScore ?? null : null,
      certificationMention: 'certificationMention' in parse.data ? (parse.data as any).certificationMention ?? null : null,
      stageHours: type === 'STAGE' ? stageHours ?? null : null,
      stageScore: type === 'STAGE' ? stageScore ?? null : null,
      stageObservations: type === 'STAGE' ? stageObservations ?? null : null,
      sealVersion: 2,
    });

    // Défense en profondeur : si le sceau reste nul malgré la garde d'entrée,
    // on n'écrit pas de ligne sans preuve (cf. `lib/attestations/issue.ts:264`).
    if (!seal) {
      return NextResponse.json({ message: 'Émission bloquée : clé de scellement indisponible.' }, { status: 503 });
    }

    // Création de l'attestation
    await prisma.attestation.create({
      data: {
        ...attestationData,
        sealHash: seal.sealHash,
        sealedAt: seal.sealedAt,
        sealVersion: seal.sealVersion,
      } as import('@prisma/client').Prisma.AttestationCreateInput
    })
    console.log('[POST /api/attestations] Success');
    return NextResponse.json({ message: 'Attestation créée', code }, { status: 201 })
  } catch (error) {
    // #321 — le détail brut (Prisma/stack) reste côté serveur.
    console.error('[POST /api/attestations] FATAL ERROR:', error);
    if (error instanceof z.ZodError) {
      console.error('Validation details:', error.issues);
    }
    return NextResponse.json({
      message: 'Erreur lors de la création de l\'attestation'
    }, { status: 500 })
  }
}
