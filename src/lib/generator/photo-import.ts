/**
 * « Ajouter depuis une photo » : le voyageur montre une capture d'écran ou une
 * photo (réservation Booking, billet, affiche de musée), Claude y relève ce
 * qui s'ajoute au voyage, et l'app le range à la bonne date après relecture.
 *
 * Ce module porte ce que l'app et la route `/api/generate/photo` partagent :
 * la forme de la requête, la lecture de la réponse, puis le placement dans
 * l'itinéraire. Fonctions pures, sans accès réseau.
 *
 * La règle est celle de l'import d'un programme : le modèle recopie ce qu'il
 * voit, et rien n'entre dans le voyage sans que le voyageur l'ait validé.
 */

import { z } from 'zod'
import type {
  Accommodation,
  Activity,
  DayItinerary,
  Transport,
} from '@/lib/itinerary-data'
import type { GeneratorFailureReason } from '@/lib/generator/errors'
import { parseAiJson } from '@/lib/generator/itinerary-json'
import { addDays, isValidIsoDate } from '@/lib/generator/itinerary-quality'
import {
  createEntityId,
  setAccommodation,
  setTransport,
  upsertActivity,
} from '@/lib/itinerary-edit'

// ── Requête ──────────────────────────────────────────────────────────────────

/** Une réservation tient en deux ou trois captures ; au-delà, on s'y perd. */
export const MAX_PHOTOS = 4
/**
 * Poids total des photos avant encodage. L'hébergement plafonne une requête à
 * 4,5 Mo et le base64 ajoute un tiers : l'app réduit les photos pour tenir.
 */
export const MAX_PHOTOS_BYTES = 3 * 1024 * 1024
const MAX_PHOTOS_BASE64_LENGTH = Math.ceil(MAX_PHOTOS_BYTES / 3) * 4
/** Taille maximale du corps de la requête, marge comprise. */
export const MAX_PHOTO_BODY = MAX_PHOTOS_BASE64_LENGTH + 4096

/** L'app réencode tout en JPEG, qui commence toujours par ces octets. */
const JPEG_BASE64_MAGIC = '/9j/'

const isoDateSchema = z.string().refine(isValidIsoDate)

export const photoRequestSchema = z.object({
  /** Les photos en JPEG, encodées en base64 sans préfixe `data:`. */
  photos: z
    .array(
      z
        .string()
        .max(MAX_PHOTOS_BASE64_LENGTH)
        .startsWith(JPEG_BASE64_MAGIC)
        .regex(/^[A-Za-z0-9+/]+={0,2}$/),
    )
    .min(1)
    .max(MAX_PHOTOS),
  /**
   * Premier et dernier jour du voyage : de quoi donner une année à « ven. 1
   * janv. ». Rien d'autre du voyage ne part.
   */
  trip: z.object({ start: isoDateSchema, end: isoDateSchema }).optional(),
})

export type PhotoRequest = z.infer<typeof photoRequestSchema>

/** Les causes d'échec du générateur, dites avec les mots de ce parcours. */
export const PHOTO_FAILURE_MESSAGES: Record<GeneratorFailureReason, string> = {
  not_configured:
    'La lecture de photos n’est pas encore disponible sur ce serveur.',
  rate_limited:
    'Vous avez fait lire beaucoup de photos d’affilée. Réessayez dans un moment.',
  overloaded:
    'Le service de lecture est très sollicité. Réessayez dans quelques minutes.',
  refused: 'Cette photo n’a pas pu être lue. Essayez-en une autre.',
  invalid_json: 'La lecture a été interrompue. Réessayez.',
  not_a_program: 'Rien à ajouter au voyage n’a été trouvé sur cette photo.',
  invalid_request:
    'Ces photos n’ont pas pu être envoyées. Essayez-en d’autres.',
  network: 'La lecture demande du réseau. Vérifiez la connexion et réessayez.',
  unknown: 'La lecture a échoué. Réessayez dans un instant.',
}

// ── Réponse du modèle ────────────────────────────────────────────────────────

/**
 * Un champ facultatif illisible est oublié, pas fatal : une heure mal écrite
 * ne doit pas faire perdre l'hôtel qui l'accompagne.
 */
function lenient<T extends z.ZodTypeAny>(schema: T) {
  return schema.optional().catch(undefined)
}

const text = (max: number) => lenient(z.string().trim().min(1).max(max))
const isoDate = lenient(isoDateSchema)
const clock = lenient(z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/))
const amount = lenient(z.number().finite().nonnegative())
const currency = lenient(
  z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{3}$/),
)
/** Le lien vient d'une image : seule une adresse web ordinaire est gardée. */
const webUrl = lenient(
  z
    .string()
    .max(500)
    .url()
    .regex(/^https?:\/\//i),
)
const coordinates = lenient(
  z.object({
    lat: z.number().min(-90).max(90),
    lng: z.number().min(-180).max(180),
  }),
)

const findingSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('accommodation'),
    name: z.string().trim().min(1).max(200),
    address: text(300),
    localAddress: text(300),
    coordinates,
    checkIn: isoDate,
    checkOut: isoDate,
    price: amount,
    currency,
    bookingReference: text(60),
    bookingUrl: webUrl,
    booked: lenient(z.boolean()),
  }),
  z.object({
    kind: z.literal('transport'),
    type: z.enum(['train', 'car', 'plane', 'bus']),
    from: text(120),
    to: text(120),
    date: isoDate,
    departureTime: clock,
    arrivalTime: clock,
    duration: text(20),
    details: text(200),
    departureAddress: text(300),
    provider: text(120),
    seat: text(20),
    gate: text(20),
    terminal: text(20),
    price: amount,
    currency,
    bookingReference: text(60),
    bookingUrl: webUrl,
    booked: lenient(z.boolean()),
  }),
  z.object({
    kind: z.literal('activity'),
    type: z.enum(['visit', 'food', 'experience', 'shopping']).catch('visit'),
    name: z.string().trim().min(1).max(200),
    description: text(300),
    date: isoDate,
    openAt: text(60),
    duration: text(20),
    address: text(300),
    coordinates,
    price: amount,
    currency,
    bookingUrl: webUrl,
  }),
])

/** Ce que le modèle a relevé sur les photos, avant placement dans le voyage. */
export type PhotoFinding = z.infer<typeof findingSchema>

/** Au-delà, ce n'est plus un ajout mais un programme entier à importer. */
const MAX_FINDINGS = 12

/** Valide chaque élément pour lui-même : un raté n'emporte pas les autres. */
export function parseFindings(value: unknown): PhotoFinding[] | null {
  const items = (value as { items?: unknown } | null)?.items
  if (!Array.isArray(items)) return null
  return items.slice(0, MAX_FINDINGS).flatMap((item) => {
    const parsed = findingSchema.safeParse(item)
    return parsed.success ? [parsed.data] : []
  })
}

/**
 * Lit la réponse du modèle. `null` : réponse illisible ou coupée, à relancer.
 * Un tableau vide est une vraie réponse : rien à ajouter sur ces photos.
 */
export function readPhotoFindings(raw: string): PhotoFinding[] | null {
  try {
    const { value, truncated } = parseAiJson(raw)
    return truncated ? null : parseFindings(value)
  } catch {
    return null
  }
}

// ── Du relevé à l'entité de l'app ────────────────────────────────────────────

/** Un élément relevé, prêt à être relu, corrigé et placé. */
export type PhotoItem =
  | { kind: 'accommodation'; entity: Accommodation; date?: string }
  | { kind: 'transport'; entity: Transport; date?: string }
  | { kind: 'activity'; entity: Activity; date?: string }

/** Retire les clés sans valeur : le modèle de l'app n'en stocke pas. */
function compact<T extends object>(value: T): T {
  return Object.fromEntries(
    Object.entries(value).filter(([, entry]) => entry !== undefined),
  ) as T
}

/** Une devise sans montant n'a rien à dire : les deux vont de pair. */
function priceOf(finding: { price?: number; currency?: string }) {
  return finding.price === undefined
    ? {}
    : { price: finding.price, currency: finding.currency }
}

function pointOf(point: { lat: number; lng: number } | undefined) {
  return point ? ([point.lat, point.lng] as [number, number]) : undefined
}

export function toPhotoItem(finding: PhotoFinding): PhotoItem {
  switch (finding.kind) {
    case 'accommodation': {
      const { checkIn } = finding
      // Un départ qui ne suit pas l'arrivée est une erreur de lecture.
      const checkOut =
        checkIn && !(finding.checkOut && finding.checkOut > checkIn)
          ? addDays(checkIn, 1)
          : finding.checkOut
      return {
        kind: 'accommodation',
        date: checkIn,
        entity: compact<Accommodation>({
          id: createEntityId('acc'),
          name: finding.name,
          address: finding.address ?? '',
          localAddress: finding.localAddress,
          coordinates: pointOf(finding.coordinates),
          bookingUrl: finding.bookingUrl ?? '',
          checkIn: checkIn ?? '',
          checkOut: checkOut ?? '',
          ...priceOf(finding),
          bookingReference: finding.bookingReference,
          status: finding.booked ? 'booked' : 'planned',
          source: 'ai',
        }),
      }
    }
    case 'transport': {
      const { kind: _kind, date, booked, price, currency, ...rest } = finding
      return {
        kind: 'transport',
        date,
        entity: compact<Transport>({
          id: createEntityId('tr'),
          ...rest,
          ...priceOf({ price, currency }),
          status: booked ? 'booked' : 'planned',
          source: 'ai',
        }),
      }
    }
    case 'activity': {
      const {
        kind: _kind,
        date,
        coordinates: point,
        price,
        currency,
        ...rest
      } = finding
      return {
        kind: 'activity',
        date,
        entity: compact<Activity>({
          id: createEntityId('act'),
          ...rest,
          coordinates: pointOf(point),
          ...priceOf({ price, currency }),
          status: 'planned',
          source: 'ai',
        }),
      }
    }
  }
}

// ── Placement ────────────────────────────────────────────────────────────────

/**
 * Journée qui reçoit l'élément, ou `null` quand c'est au voyageur de choisir.
 *
 * Un hébergement appartient à son jour d'arrivée. Arrivé avant le début du
 * voyage, il revient à la première journée qu'il couvre. Une date hors du
 * voyage n'est jamais rabattue ailleurs : mieux vaut demander que ranger un
 * hôtel au mauvais soir.
 */
export function suggestDayIndex(
  item: PhotoItem,
  itinerary: readonly DayItinerary[],
  focusDayIndex?: number,
): number | null {
  const { date } = item
  if (!date) {
    return focusDayIndex !== undefined && itinerary[focusDayIndex]
      ? focusDayIndex
      : null
  }
  const exact = itinerary.findIndex((day) => day.date === date)
  if (exact !== -1) return exact
  if (item.kind !== 'accommodation') return null
  const { checkOut } = item.entity
  const covered = itinerary.findIndex(
    (day) => day.date > date && day.date < checkOut,
  )
  return covered === -1 ? null : covered
}

export interface PlacedItem {
  item: PhotoItem
  dayIndex: number
}

export interface PhotoPlan {
  /** L'itinéraire une fois tout ajouté. */
  itinerary: DayItinerary[]
  /**
   * Ce qu'il faut savoir avant de valider, par identifiant d'entité : ce qui
   * sera remplacé, complété, ou rangé autrement qu'on l'imagine.
   */
  notes: Record<string, string>
}

const sameText = (a: string | undefined, b: string | undefined) =>
  Boolean(a && b) &&
  a!.trim().toLocaleLowerCase('fr-FR') === b!.trim().toLocaleLowerCase('fr-FR')

/**
 * Complète une entité déjà au programme : la photo l'emporte sur ce qu'elle
 * précise, le reste (identifiant, images, notes) est gardé.
 */
function complete<T extends { id: string }>(current: T, found: T): T {
  const filled = Object.fromEntries(
    Object.entries(found).filter(([, value]) => value !== ''),
  )
  return { ...current, ...filled, id: current.id }
}

/** « Paris → Vienne », ou ce qu'on en sait. */
export function transportRoute(transport: Transport): string {
  return (
    [transport.from, transport.to].filter(Boolean).join(' → ') ||
    transport.details ||
    'Trajet'
  )
}

/**
 * Une journée ne porte qu'un trajet : la correspondance du même jour devient
 * une activité de type transport, horaires compris.
 */
function toConnection(transport: Transport): Activity {
  const times = [transport.departureTime, transport.arrivalTime]
    .filter(Boolean)
    .join(' → ')
  return compact<Activity>({
    id: transport.id,
    name: transportRoute(transport),
    type: 'transport',
    description:
      [
        times,
        transport.details,
        transport.provider,
        transport.seat && `place ${transport.seat}`,
        transport.terminal && `terminal ${transport.terminal}`,
        transport.gate && `porte ${transport.gate}`,
        transport.bookingReference && `réf. ${transport.bookingReference}`,
      ]
        .filter(Boolean)
        .join(' · ') || undefined,
    duration: transport.duration,
    address: transport.departureAddress,
    bookingUrl: transport.bookingUrl,
    price: transport.price,
    currency: transport.currency,
    status: 'planned',
    source: transport.source,
  })
}

/**
 * Ajoute les éléments retenus à l'itinéraire. L'écran de relecture appelle la
 * même fonction pour annoncer les remplacements : ce qui est montré est
 * exactement ce qui sera enregistré.
 */
export function planAdditions(
  itinerary: readonly DayItinerary[],
  placed: readonly PlacedItem[],
): PhotoPlan {
  const days = [...itinerary]
  const notes: Record<string, string> = {}
  const daysWithNewTransport = new Set<number>()

  for (const { item, dayIndex } of placed) {
    const day = days[dayIndex]
    if (!day) continue

    if (item.kind === 'activity') {
      const twin = day.activities.find((activity) =>
        sameText(activity.name, item.entity.name),
      )
      if (twin) {
        notes[item.entity.id] =
          `Complète « ${twin.name} », déjà prévu ce jour-là.`
      }
      days[dayIndex] = upsertActivity(
        day,
        twin
          ? { ...complete(twin, item.entity), status: twin.status }
          : item.entity,
      )
      continue
    }

    if (item.kind === 'transport') {
      if (daysWithNewTransport.has(dayIndex)) {
        notes[item.entity.id] =
          'Deuxième trajet du jour : il sera rangé dans les activités.'
        days[dayIndex] = upsertActivity(day, toConnection(item.entity))
        continue
      }
      daysWithNewTransport.add(dayIndex)
      if (day.transport) {
        notes[item.entity.id] =
          `Remplace le trajet « ${transportRoute(day.transport)} ».`
      }
      days[dayIndex] = setTransport(day, item.entity)
      continue
    }

    const stay: Accommodation = item.entity.checkIn
      ? item.entity
      : {
          ...item.entity,
          checkIn: day.date,
          checkOut:
            item.entity.checkOut > day.date
              ? item.entity.checkOut
              : addDays(day.date, 1),
        }
    const current = day.accommodation
    const same = sameText(current?.name, stay.name)
    const replaced = new Set<string>()
    if (current && !same) replaced.add(current.name)
    days[dayIndex] = setAccommodation(
      day,
      current && same ? complete(current, stay) : stay,
    )
    // Un voyage importé porte souvent l'hôtel sur chaque nuit : sans ce
    // ménage, l'ancien reviendrait dès le deuxième soir du nouveau séjour.
    for (let index = dayIndex + 1; index < days.length; index++) {
      const night = days[index]
      const covered = night.date >= stay.checkIn && night.date < stay.checkOut
      if (!covered || !night.accommodation) continue
      if (!sameText(night.accommodation.name, stay.name)) {
        replaced.add(night.accommodation.name)
      }
      days[index] = setAccommodation(night, undefined)
    }
    if (replaced.size > 0) {
      notes[item.entity.id] =
        `Remplace ${[...replaced].map((name) => `« ${name} »`).join(', ')}.`
    } else if (same) {
      notes[item.entity.id] =
        `Complète « ${current?.name} », déjà prévu ce soir-là.`
    }
  }

  return { itinerary: days, notes }
}
