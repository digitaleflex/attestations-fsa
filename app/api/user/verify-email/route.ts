// app/api/user/verify-email/route.ts
// Vérification d'email via token
// Valide le token et marque l'email comme vérifié
import { onEmailVerified } from '@/lib/accounts/on-email-verified'
import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { handleApiError } from '@/lib/error-handler'
import { sanitizeInput } from '@/lib/sanitization'
import { getAuth } from '@/lib/auth'

/**
 * Le lien est ouvert depuis la boîte mail, souvent SANS session (autre
 * navigateur, session expirée). Si une session valide existe, on envoie
 * vers le tableau de bord avec un popup de confirmation ; sinon vers la
 * page de connexion avec un bandeau de succès (le candidat se connecte
 * et retrouve son tableau de bord).
 */
async function hasValidSession(request: Request): Promise<boolean> {
  try {
    const auth = await getAuth()
    const session = await auth.api.getSession({ headers: request.headers })
    return !!session?.user
  } catch {
    return false
  }
}

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url)
    const token = searchParams.get('token')

    if (!token) {
      return NextResponse.redirect(
        new URL('/verification-error?reason=missing-token', request.url)
      )
    }

    // Sanitization
    const sanitizedToken = sanitizeInput(token)

    // Trouver le token de vérification
    const verification = await prisma.verification.findFirst({
      where: {
        identifier: { startsWith: 'email_verify:' },
        value: sanitizedToken,
        expiresAt: { gt: new Date() },  // Token non expiré
      }
    })

    if (!verification) {
      return NextResponse.redirect(
        new URL('/verification-error?reason=invalid-token', request.url)
      )
    }

    // Extraire userId de l'identifier
    const userId = verification.identifier.split(':')[1]

    // Vérifier que l'utilisateur existe
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, email: true, emailVerified: true }
    })

    if (!user) {
      return NextResponse.redirect(
        new URL('/verification-error?reason=user-not-found', request.url)
      )
    }

    // Vérifier si déjà vérifié
    if (user.emailVerified) {
      return NextResponse.redirect(
        new URL('/verification-error?reason=already-verified', request.url)
      )
    }

    // Marquer l'email comme vérifié
    await prisma.user.update({
      where: { id: userId },
      data: {
        emailVerified: new Date(),
        updatedAt: new Date()
      }
    })

    // Code FSA personnel + rattachement des demandes sans compte (ne lève jamais).
    await onEmailVerified(userId)

    // Supprimer le token (usage unique)
    await prisma.verification.delete({
      where: { id: verification.id }
    })

    // Logger l'événement
    console.log(`[SECURITY] Email verified for user: ${user.email}`)

    // Succès : tableau de bord + popup si déjà connecté, sinon connexion
    // avec bandeau de succès (le proxy laisse passer cette route sans session).
    const destination = (await hasValidSession(request))
      ? '/dashboard?email-confirmed=1'
      : '/auth?email-confirmed=1'
    return NextResponse.redirect(new URL(destination, request.url))

  } catch (error: any) {
    console.error('Verify email error:', error)
    return handleApiError(error, {
      route: '/api/user/verify-email',
      operation: 'verify_email',
    })
  }
}
