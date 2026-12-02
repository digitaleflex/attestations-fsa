// app/api/user/verify-email/route.ts
// Vérification d'email via token
// Valide le token et marque l'email comme vérifié
import { onEmailVerified } from '@/lib/accounts/on-email-verified'
import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { handleApiError } from '@/lib/error-handler'
import { sanitizeInput } from '@/lib/sanitization'
import { getAuth } from '@/lib/auth'
import { applyRateLimit } from '@/lib/rate-limit'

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


/**
 * Origine publique à utiliser pour les redirections.
 *
 * Derrière Traefik/Docker, `request.url` peut valoir `http://0.0.0.0:3000` :
 * le navigateur recevait alors une redirection vers une adresse interne
 * injoignable (page blanche). On privilégie l'URL publique configurée, puis
 * les en-têtes de proxy, puis l'origine de la requête en dernier recours.
 */
function publicOrigin(request: Request): string {
  const configured = process.env.NEXT_PUBLIC_APP_URL?.trim()
  if (configured) {
    try {
      return new URL(configured).origin
    } catch {
      // valeur invalide : on passe aux en-têtes de proxy
    }
  }

  const forwardedHost = request.headers.get('x-forwarded-host')?.split(',')[0]?.trim()
  const forwardedProto = request.headers.get('x-forwarded-proto')?.split(',')[0]?.trim()
  if (forwardedHost) return `${forwardedProto || 'https'}://${forwardedHost}`

  const host = request.headers.get('host')?.trim()
  if (host) {
    const proto = host.startsWith('localhost') || host.startsWith('127.0.0.1') ? 'http' : 'https'
    return `${proto}://${host}`
  }

  return new URL(request.url).origin
}

export async function GET(request: Request) {
  try {
    // Boucle de devinette du token : quota dédié (distinct des envois).
    const rateLimit = await applyRateLimit(request, 'emailVerificationClick')
    if (!rateLimit.allowed && rateLimit.response) {
      return rateLimit.response
    }

    const { searchParams } = new URL(request.url)
    const token = searchParams.get('token')

    if (!token) {
      return NextResponse.redirect(
        new URL('/verification-error?reason=missing-token', publicOrigin(request))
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
        new URL('/verification-error?reason=invalid-token', publicOrigin(request))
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
        new URL('/verification-error?reason=user-not-found', publicOrigin(request))
      )
    }

    // Vérifier si déjà vérifié
    if (user.emailVerified) {
      return NextResponse.redirect(
        new URL('/verification-error?reason=already-verified', publicOrigin(request))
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
    // Logger l'événement sans PII (jamais d'e-mail en clair dans les logs).
    console.log(`[SECURITY] Email verified for user id: ${user.id}`)

    // Succès : tableau de bord + popup si déjà connecté, sinon connexion
    // avec bandeau de succès (le proxy laisse passer cette route sans session).
    const destination = (await hasValidSession(request))
      ? '/dashboard?email-confirmed=1'
      : '/auth?email-confirmed=1'
    return NextResponse.redirect(new URL(destination, publicOrigin(request)))

  } catch (error: any) {
    console.error('Verify email error:', error)
    return handleApiError(error, {
      route: '/api/user/verify-email',
      operation: 'verify_email',
    })
  }
}
