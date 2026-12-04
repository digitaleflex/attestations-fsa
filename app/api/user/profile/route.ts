import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { z } from 'zod';
import { getCurrentUser } from '@/lib/auth';
import { revokeUserSessions } from '@/lib/account-status';
import { createAuditLog } from '@/lib/audit';
import { createNotification } from '@/lib/notifications';
import { maskUserFsaCode } from '@/lib/accounts/fsa-code';

// Schéma de validation pour la modification du profil
const UserProfileSchema = z.object({
  name: z.string().min(2, 'Le nom doit contenir au moins 2 caractères').optional(),
  email: z.string().email('Email invalide').optional(),
  phone: z.string().optional(),
  address: z.string().optional(),
  birthDate: z.string().optional(),
  birthPlace: z.string().optional(),
  oldPassword: z.string().min(8, 'Le mot de passe doit contenir au moins 8 caractères').optional(),
  newPassword: z.string().min(8, 'Le mot de passe doit contenir au moins 8 caractères').optional(),
  gender: z.enum(['M', 'F']).optional(),
});

// GET /api/user/profile - Récupérer le profil de l'utilisateur connecté
export async function GET(request: Request) {
  try {
    const userSession = await getCurrentUser(request);
    if (!userSession) {
      return NextResponse.json({ error: 'Non autorisé - Connexion requise' }, { status: 401 });
    }

    const userId = userSession.id;
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        name: true,
        email: true,
        birthDate: true,
        birthPlace: true,
        phone: true,
        address: true,
        role: true,
        gender: true,
        emailVerified: true,
        fsaCode: true,
        formationId: true,
        avatarKey: true,
        createdAt: true,
        reclamations: {
          where: { type: "CORRECTION", status: "PENDING" },
          take: 1
        }
      }
    });

    if (!user) {
      return NextResponse.json({ error: 'Utilisateur non trouvé' }, { status: 404 });
    }

    // Le verrouillage est exposé au client pour guider le candidat vers la
    // demande de correction au lieu d'un message d'erreur générique.
    const hasOfficialHistory = Boolean(
      (await prisma.examSession.findFirst({ where: { userId }, select: { id: true } })) ||
      (await prisma.attestation.findFirst({ where: { userId }, select: { id: true } })),
    );

    let avatarUrl: string | null = null;
    const typedUser = user as typeof user & { avatarKey?: string | null };
    if (typedUser.avatarKey) {
      try {
        const { getStorage } = await import('@/lib/storage');
        const { DEFAULT_READ_URL_TTL_SECONDS } = await import('@/lib/storage/keys');
        avatarUrl = await getStorage().getSignedUrl(typedUser.avatarKey, DEFAULT_READ_URL_TTL_SECONDS);
      } catch {
        avatarUrl = null;
      }
    }

    // Même règle que le tableau de bord : le code complet reste côté serveur,
    // sa révélation est un endpoint dédié et audité.
    const { fsaCode, ...safeUser } = user;

    return NextResponse.json({
      ...safeUser,
      hasFsaCode: Boolean(fsaCode),
      fsaCodeMasked: maskUserFsaCode(fsaCode),
      avatarUrl,
      identityLocked: hasOfficialHistory,
    });
  } catch (error: unknown) {
    console.error('Erreur profil user:', error);
    return NextResponse.json({ error: 'Erreur serveur' }, { status: 500 });
  }
}

// PATCH /api/user/profile - Mettre à jour le profil de l'utilisateur
export async function PATCH(request: Request) {
  try {
    const userSession = await getCurrentUser(request);
    if (!userSession) {
      return NextResponse.json({ error: 'Non autorisé - Connexion requise' }, { status: 401 });
    }

    const userId = userSession.id;

    const body = await request.json();
    const parse = UserProfileSchema.safeParse(body);

    if (!parse.success) {
      return NextResponse.json({
        message: 'Données invalides',
        details: parse.error.issues
      }, { status: 400 });
    }

    const { name, email, phone, address, birthDate, birthPlace, gender, oldPassword, newPassword } = parse.data;

    // L'approbation d'identité porte sur des valeurs précises. Toute
    // modification ultérieure doit remettre le dossier en revue : sinon un
    // candidat resterait VERIFIED avec une identité différente de celle que
    // l'admin a examinée.
    const currentIdentity = await prisma.user.findUnique({
      where: { id: userId },
      select: {
        name: true,
        birthDate: true,
        birthPlace: true,
        address: true,
        identityStatus: true,
      },
    });

    const parsedBirthDate = birthDate
      ? (() => {
          const match = birthDate.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
          if (match) {
            const [, d, m, y] = match;
            return new Date(parseInt(y), parseInt(m) - 1, parseInt(d), 12, 0, 0);
          }
          return new Date(birthDate);
        })()
      : null;

    const sameDay = (a: Date | null | undefined, b: Date) =>
      Boolean(
        a &&
          a.getFullYear() === b.getFullYear() &&
          a.getMonth() === b.getMonth() &&
          a.getDate() === b.getDate(),
      );

    const identityFieldsChanged =
      currentIdentity?.identityStatus === 'VERIFIED' &&
      Boolean(
        (name !== undefined && name !== currentIdentity.name) ||
        (birthPlace !== undefined && birthPlace !== currentIdentity.birthPlace) ||
        (address !== undefined && address !== currentIdentity.address) ||
        (parsedBirthDate !== null &&
          !sameDay(currentIdentity.birthDate, parsedBirthDate)),
      );

    // 🔒 SÉCURITÉ : après un examen passé ou une attestation délivrée, les
    // données d'identité ne se modifient plus depuis le profil : le candidat
    // doit passer par une demande de correction examinée par un administrateur.
    //
    // On compare les VALEURS et non la simple présence des champs : le client
    // renvoie toujours le formulaire complet. Sans cette comparaison, changer
    // un téléphone ou une adresse était refusé à tort (message IDENTITY_LOCKED)
    // et le candidat ne pouvait plus rien corriger.
    const identityUpdateRequested =
      (name !== undefined && name.trim() !== (currentIdentity?.name ?? "").trim()) ||
      (birthPlace !== undefined &&
        birthPlace.trim() !== (currentIdentity?.birthPlace ?? "").trim()) ||
      (parsedBirthDate !== null && !sameDay(currentIdentity?.birthDate, parsedBirthDate));

    if (identityUpdateRequested) {
      const hasOfficialHistory = await prisma.examSession.findFirst({
        where: { userId }, select: { id: true }
      }) || await prisma.attestation.findFirst({
        where: { userId }, select: { id: true }
      });

      if (hasOfficialHistory) {
        return NextResponse.json({
          message: 'Vos données d\'identité (nom, date/lieu de naissance) sont verrouillées car vous avez un historique officiel (examen ou attestation). Veuillez utiliser le formulaire de demande de correction.',
          code: 'IDENTITY_LOCKED'
        }, { status: 403 });
      }
    }

    // Vérifier les conflits d'email
    if (email) {
      const existingUser = await prisma.user.findFirst({
        where: { email, NOT: { id: userId } }
      });
      if (existingUser) {
        return NextResponse.json({
          message: 'Cet email est déjà utilisé par un autre utilisateur'
        }, { status: 400 });
      }
    }

    // Préparation des données à mettre à jour
    const updateData: import('@prisma/client').Prisma.UserUpdateInput = {};

    if (name) updateData.name = name;
    if (email) {
      updateData.email = email;
      // Le nouveau destinataire n'a rien prouvé : sans cette remise à null,
      // l'utilisateur restait « email vérifié » sur une adresse qu'il vient
      // de saisir (contournement de `requireEmailVerification` en production).
      updateData.emailVerified = null;
    }
    if (phone) updateData.phone = phone;
    if (address) updateData.address = address;
    if (birthDate) {
      // 🩺 Support du format français jj/mm/aaaa
      const match = birthDate.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
      if (match) {
        const [, d, m, y] = match;
        updateData.birthDate = new Date(parseInt(y), parseInt(m) - 1, parseInt(d), 12, 0, 0);
      } else {
        updateData.birthDate = new Date(birthDate);
      }
    }
    if (birthPlace) updateData.birthPlace = birthPlace;
    if (gender) updateData.gender = gender;

    if (identityFieldsChanged) {
      updateData.identityStatus = 'PENDING';
      updateData.identityVerifiedAt = null;
      updateData.identitySubmittedAt = new Date();
      updateData.identityRejectReason =
        "Vos informations d'identité ont changé. Une nouvelle vérification est nécessaire.";
    }

    // Gestion du changement de mot de passe (Compatibilité Hybride)
    if (oldPassword && newPassword) {
      const { auth } = await import('@/lib/auth');
      const { hashPassword, verifyPassword } = await import('better-auth/crypto');
      
      try {
        // 1. Essai de changement via Better Auth (Gère la table Account)
        await auth.api.changePassword({
          headers: request.headers,
          body: {
            currentPassword: oldPassword,
            newPassword: newPassword,
            revokeOtherSessions: true,
          }
        });
        console.log(`[PROFILE] Password updated via Better Auth for user ${userId}`);
      } catch (authError: any) {
        // 2. Si échec, vérification si c'est un utilisateur legacy (table User uniquement ou hash format différent)
        const user = await prisma.user.findUnique({
          where: { id: userId },
          select: { password: true }
        });

        if (user?.password) {
          const valid = await verifyPassword({
            hash: user.password,
            password: oldPassword
          });

          if (!valid) {
            return NextResponse.json({ message: 'Ancien mot de passe incorrect' }, { status: 401 });
          }
          // Mise à jour de la table User
          const hashedPassword = await hashPassword(newPassword);
          updateData.password = hashedPassword;

          // Mise à jour forcée de la table Account pour synchronisation
          await prisma.account.updateMany({
            where: { userId, providerId: 'credential' },
            data: { password: hashedPassword }
          });

          console.log(`[PROFILE] Password updated via Handled check for user ${userId}`);
        } else {
          // Si pas de password dans User et échec Better Auth
          return NextResponse.json({ 
            message: authError.message || 'Échec de la modification du mot de passe' 
          }, { status: 400 });
        }
      }
    }

    // Mise à jour
    const updatedUser = await prisma.user.update({
      where: { id: userId },
      data: updateData,
      select: {
        id: true,
        name: true,
        email: true,
        phone: true,
        address: true,
        birthDate: true,
        birthPlace: true,
        gender: true,
      }
    });

    if (identityFieldsChanged) {
      await createAuditLog({
        userId,
        action: 'IDENTITY_INVALIDATED',
        resource: 'User',
        resourceId: userId,
        newValue: {
          reason: 'identity_fields_changed',
          changed: [
            name !== undefined && name !== currentIdentity?.name ? 'name' : null,
            birthDate !== undefined ? 'birthDate' : null,
            birthPlace !== undefined && birthPlace !== currentIdentity?.birthPlace ? 'birthPlace' : null,
            address !== undefined && address !== currentIdentity?.address ? 'address' : null,
          ].filter(Boolean),
        },
        ipAddress: request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? null,
      });
      await createNotification({
        userId,
        type: 'GENERAL',
        title: 'Identité à vérifier à nouveau',
        message:
          "Vos informations d'identité ont changé. Déposez votre pièce à jour pour recevoir vos attestations.",
        link: '/profile',
      });
    }

    // Changement d'adresse : les sessions ouvertes sur l'ancienne identité
    // sont révoquées. L'utilisateur devra se reconnecter, puis vérifier la
    // nouvelle adresse par OTP (le login non vérifié propose ce flux).
    if (email) {
      await revokeUserSessions(userId);
    }

    return NextResponse.json({
      message: 'Profil mis à jour avec succès',
      user: updatedUser
    });

  } catch (error: unknown) {
    console.error('Erreur mise à jour profil:', error);
    return NextResponse.json({
      error: 'Erreur lors de la mise à jour du profil'
    }, { status: 500 });
  }
}
