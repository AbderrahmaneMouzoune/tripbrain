// « Ajouter depuis une photo » : le client envoie une à quatre photos, le
// serveur demande à Claude d'y relever hébergements, trajets et activités, et
// renvoie une liste validée. Rien n'est enregistré ici : c'est l'app qui place
// les éléments, après relecture par le voyageur.
//
// Mêmes garde-fous que les autres routes du générateur. Ni les photos ni la
// réponse ne sont journalisées ou conservées.

import {
  completeText,
  generatorModel,
  isGeneratorConfigured,
  toGeneratorError,
} from '@/lib/generator/claude'
import {
  FAILURE_STATUS,
  type GeneratorFailureReason,
} from '@/lib/generator/errors'
import { todayIso } from '@/lib/generator/itinerary-quality'
import { checkGeneratorOrigin } from '@/lib/generator/origin'
import {
  MAX_PHOTO_BODY,
  PHOTO_FAILURE_MESSAGES,
  photoRequestSchema,
  readPhotoFindings,
} from '@/lib/generator/photo-import'
import { buildPhotoPrompt } from '@/lib/generator/photo-prompt'
import { createRateLimiter, getClientKey } from '@/lib/rate-limit'
import { preflightResponse } from '@/lib/share-cors'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
/** Une lecture prend une dizaine de secondes ; la marge couvre un repli. */
export const maxDuration = 120

/** Une lecture coûte bien moins qu'un voyage entier, et se répète plus. */
const checkRateLimit = createRateLimiter({ limit: 20, windowMs: 60 * 60_000 })

export async function OPTIONS(request: Request) {
  return preflightResponse(request)
}

export async function POST(request: Request) {
  const { allowed, headers: cors } = checkGeneratorOrigin(request)
  const fail = (
    reason: GeneratorFailureReason,
    extraHeaders: Record<string, string> = {},
  ): Response =>
    Response.json(
      { error: PHOTO_FAILURE_MESSAGES[reason], reason },
      {
        status: FAILURE_STATUS[reason],
        headers: { ...cors, ...extraHeaders },
      },
    )

  if (!allowed) {
    return Response.json(
      { error: 'Origine non autorisée.', reason: 'invalid_request' },
      { status: 403, headers: cors },
    )
  }
  if (!isGeneratorConfigured()) return fail('not_configured')

  const verdict = checkRateLimit(getClientKey(request))
  if (!verdict.allowed) {
    return fail('rate_limited', { 'Retry-After': String(verdict.retryAfter) })
  }

  const declared = Number(request.headers.get('content-length') ?? 0)
  if (declared > MAX_PHOTO_BODY) return fail('invalid_request')
  let body: unknown
  try {
    const text = await request.text()
    if (text.length > MAX_PHOTO_BODY) return fail('invalid_request')
    body = JSON.parse(text)
  } catch {
    return fail('invalid_request')
  }
  const parsed = photoRequestSchema.safeParse(body)
  if (!parsed.success) return fail('invalid_request')

  let text: string
  let truncated: boolean
  try {
    ;({ text, truncated } = await completeText(
      buildPhotoPrompt(parsed.data, todayIso()),
      { route: 'photo' },
      request.signal,
    ))
  } catch (error) {
    const { reason } = toGeneratorError(error)
    console.error('Lecture de photo impossible', {
      reason,
      model: generatorModel(),
    })
    return fail(reason)
  }

  const items = truncated ? null : readPhotoFindings(text)
  if (!items) {
    console.error('Lecture de photo illisible', { truncated })
    return fail('invalid_json')
  }

  return Response.json(
    { items },
    { headers: { ...cors, 'Cache-Control': 'no-store' } },
  )
}
