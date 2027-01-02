'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import {
  BedDouble,
  Camera,
  Check,
  Image as ImageIcon,
  Loader2,
  Pencil,
  Sparkles,
  TriangleAlert,
  X,
} from 'lucide-react'
import { useAppNav } from '@/components/app/navigation'
import type { ScreenProps } from '@/components/app/screen-props'
import { useTrip } from '@/components/app/trip-provider'
import {
  ACTIVITY_TYPE_LABELS,
  formatDateRange,
  formatPrice,
  longDate,
  TRANSPORT_TYPE_LABELS,
} from '@/components/day/day-logic'
import { ACTIVITY_ICONS, TRANSPORT_ICONS } from '@/components/day/day-ui'
import { useDocumentPickers } from '@/components/documents/document-pickers'
import { EntityEditSheet } from '@/components/edit/entity-edit-sheet'
import { BottomSheet } from '@/components/mobile/bottom-sheet'
import { IconBadge } from '@/components/mobile/icon-badge'
import { OptionCard } from '@/components/mobile/option-card'
import { Button } from '@/components/ui/button'
import { trackEvent } from '@/lib/analytics/client'
import {
  accommodationForm,
  activityForm,
  transportForm,
} from '@/lib/edit-fields'
import { countNights } from '@/lib/entity-draft'
import {
  GeneratorRequestError,
  isAbortError,
  requestPhotoReading,
} from '@/lib/generator/api'
import { PhotoFileError, preparePhotos } from '@/lib/generator/photo-files'
import { isValidIsoDate } from '@/lib/generator/itinerary-quality'
import {
  MAX_PHOTOS,
  PHOTO_FAILURE_MESSAGES,
  planAdditions,
  suggestDayIndex,
  toPhotoItem,
  transportRoute,
  type PhotoItem,
  type PlacedItem,
} from '@/lib/generator/photo-import'
import type {
  Accommodation,
  Activity,
  DayItinerary,
  Transport,
} from '@/lib/itinerary-data'
import { triggerHaptic } from '@/lib/native-app'

/** Un élément en relecture ; `null` : le voyageur doit choisir la journée. */
interface Draft {
  item: PhotoItem
  dayIndex: number | null
}

type Step =
  | { name: 'pick' }
  | { name: 'reading'; count: number }
  | { name: 'review' }
  | { name: 'done'; added: PlacedItem[] }

const isPlaced = (draft: Draft): draft is PlacedItem => draft.dayIndex !== null

/**
 * « Ajouter depuis une photo » : une capture de réservation, un billet ou une
 * affiche, lus par l'IA puis rangés à la bonne date. Rien n'entre dans le
 * voyage avant la relecture, où chaque élément se corrige, se déplace ou se
 * retire.
 */
export function AddFromPhotoSheet({
  screen,
  onClose,
}: ScreenProps<'add-from-photo'>) {
  const { itinerary, replaceItinerary } = useTrip()
  const { replace } = useAppNav()
  const [step, setStep] = useState<Step>({ name: 'pick' })
  const [drafts, setDrafts] = useState<Draft[]>([])
  const [editingId, setEditingId] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const request = useRef<AbortController | null>(null)

  // Fermer la feuille coupe la lecture : personne ne la verra, autant ne pas
  // la payer.
  useEffect(() => () => request.current?.abort(), [])

  const read = async (files: File[]) => {
    setError(null)
    if (files.length > MAX_PHOTOS) {
      setError(`Choisissez ${MAX_PHOTOS} photos au maximum.`)
      triggerHaptic('error')
      return
    }
    const controller = new AbortController()
    request.current = controller
    setStep({ name: 'reading', count: files.length })
    try {
      const photos = await preparePhotos(files)
      if (controller.signal.aborted) return
      const start = itinerary[0]?.date
      const end = itinerary[itinerary.length - 1]?.date
      const findings = await requestPhotoReading(
        {
          photos,
          ...(isValidIsoDate(start) && isValidIsoDate(end)
            ? { trip: { start, end } }
            : {}),
        },
        controller.signal,
      )
      if (controller.signal.aborted) return
      trackEvent('photo_read', {
        photos_count: files.length,
        items_count: findings.length,
      })
      if (findings.length === 0) {
        setError(
          'Rien à ajouter au voyage n’a été trouvé. Essayez une capture où l’on voit le nom et les dates.',
        )
        setStep({ name: 'pick' })
        triggerHaptic('warning')
        return
      }
      setDrafts(
        findings.map((finding) => {
          const item = toPhotoItem(finding)
          return {
            item,
            dayIndex: suggestDayIndex(item, itinerary, screen.dayIndex),
          }
        }),
      )
      setStep({ name: 'review' })
      triggerHaptic('success')
    } catch (caught) {
      if (controller.signal.aborted || isAbortError(caught)) return
      const reason =
        caught instanceof GeneratorRequestError ? caught.reason : 'unknown'
      if (caught instanceof PhotoFileError) {
        setError(caught.message)
      } else {
        trackEvent('photo_read_failed', { reason })
        setError(PHOTO_FAILURE_MESSAGES[reason])
      }
      setStep({ name: 'pick' })
      triggerHaptic('error')
    }
  }

  const { open, inputs } = useDocumentPickers({
    onFiles: (files) => void read(files),
  })

  const plan = useMemo(
    () => planAdditions(itinerary, drafts.filter(isPlaced)),
    [itinerary, drafts],
  )
  const ready = drafts.length > 0 && drafts.every(isPlaced)

  const patch = (id: string, next: Partial<Draft>) =>
    setDrafts((current) =>
      current.map((draft) =>
        draft.item.entity.id === id ? { ...draft, ...next } : draft,
      ),
    )

  const remove = (id: string) => {
    const rest = drafts.filter((draft) => draft.item.entity.id !== id)
    setDrafts(rest)
    if (rest.length === 0) setStep({ name: 'pick' })
  }

  const save = async () => {
    if (!ready || saving) return
    const added = drafts.filter(isPlaced)
    const countOf = (kind: PhotoItem['kind']) =>
      added.filter(({ item }) => item.kind === kind).length
    setSaving(true)
    setError(null)
    try {
      await replaceItinerary(plan.itinerary)
      trackEvent('photo_items_added', {
        accommodations_count: countOf('accommodation'),
        transports_count: countOf('transport'),
        activities_count: countOf('activity'),
      })
      triggerHaptic('success')
      setStep({ name: 'done', added })
    } catch {
      triggerHaptic('error')
      setError('L’enregistrement a échoué. Réessayez.')
    } finally {
      setSaving(false)
    }
  }

  const editing = drafts.find((draft) => draft.item.entity.id === editingId)

  const title =
    step.name === 'reading'
      ? 'Lecture en cours…'
      : step.name === 'review'
        ? drafts.length > 1
          ? `${drafts.length} éléments trouvés`
          : 'Voici ce qui a été lu'
        : step.name === 'done'
          ? addedTitle(step.added)
          : 'Ajouter depuis une photo'

  const description =
    step.name === 'review'
      ? 'Vérifiez avant d’ajouter : une photo peut être mal lue.'
      : step.name === 'pick'
        ? 'Une réservation, un billet, une affiche : l’app la lit et la range au bon jour.'
        : undefined

  return (
    <>
      <BottomSheet
        // Le formulaire s'ouvre en plein écran : la feuille s'efface le temps
        // de la correction, sans rien perdre de la relecture.
        open={!editing}
        onOpenChange={(next) => !next && onClose()}
        title={title}
        description={description}
        className="bg-background"
        footer={
          step.name === 'review' ? (
            <>
              {error && <ErrorLine>{error}</ErrorLine>}
              <Button
                size="xl"
                className="w-full"
                disabled={!ready || saving}
                onClick={() => void save()}
              >
                {saving && <Loader2 className="animate-spin" aria-hidden />}
                {ready ? 'Ajouter au voyage' : 'Choisissez la journée'}
              </Button>
            </>
          ) : step.name === 'done' ? (
            <>
              <Button
                size="xl"
                className="w-full"
                onClick={() => {
                  const { dayIndex } = step.added[0]
                  // Ouverte depuis cette journée, la feuille n'a qu'à se fermer.
                  if (dayIndex === screen.dayIndex) onClose()
                  else replace({ kind: 'day', dayIndex })
                }}
              >
                Voir la journée
              </Button>
              <Button
                variant="ghost"
                className="min-h-11 font-extrabold"
                onClick={() => {
                  setDrafts([])
                  setStep({ name: 'pick' })
                }}
              >
                Lire une autre photo
              </Button>
            </>
          ) : undefined
        }
      >
        {inputs}
        {step.name === 'pick' && (
          <div className="flex flex-col gap-2.5 pt-1">
            <OptionCard
              icon={ImageIcon}
              title="Choisir dans mes photos"
              description={`Captures d’écran ou photos, ${MAX_PHOTOS} au maximum`}
              onClick={() => open('photos')}
            />
            <OptionCard
              icon={Camera}
              tone="secondary"
              title="Prendre une photo"
              description="Un billet papier, une affiche, une carte"
              onClick={() => open('scan')}
            />
            {error && <ErrorLine>{error}</ErrorLine>}
            <p className="text-muted-foreground mt-1.5 flex items-start gap-2 text-xs leading-normal">
              <Sparkles className="mt-0.5 size-4 shrink-0" aria-hidden />
              <span>
                En choisissant une photo, vous acceptez qu’elle soit envoyée à
                Claude, l’IA d’Anthropic, pour être lue. TripBrain ne la
                conserve pas. Évitez les pièces d’identité.{' '}
                <Link
                  href="/politique-de-confidentialite#lecture-ia"
                  className="underline underline-offset-2"
                >
                  En savoir plus
                </Link>
              </span>
            </p>
          </div>
        )}
        {step.name === 'reading' && (
          <div
            role="status"
            className="flex flex-col items-center gap-4 py-8 text-center"
          >
            <Loader2
              className="text-primary size-10 animate-spin"
              aria-hidden
            />
            <p className="text-muted-foreground text-sm font-bold">
              {step.count > 1
                ? `L’IA lit vos ${step.count} photos. Quelques secondes suffisent.`
                : 'L’IA lit votre photo. Quelques secondes suffisent.'}
            </p>
            <Button
              variant="ghost"
              className="min-h-11 font-extrabold"
              onClick={() => {
                request.current?.abort()
                setStep({ name: 'pick' })
              }}
            >
              Arrêter
            </Button>
          </div>
        )}
        {step.name === 'review' && (
          <ul className="flex flex-col gap-3 pt-1">
            {drafts.map(({ item, dayIndex }) => (
              <ReviewCard
                key={item.entity.id}
                item={item}
                dayIndex={dayIndex}
                itinerary={itinerary}
                note={plan.notes[item.entity.id]}
                onDayChange={(next) =>
                  patch(item.entity.id, { dayIndex: next })
                }
                onEdit={() => setEditingId(item.entity.id)}
                onRemove={() => remove(item.entity.id)}
              />
            ))}
          </ul>
        )}
        {step.name === 'done' && (
          <ul className="flex flex-col gap-2 pt-1" role="status">
            {step.added.map(({ item, dayIndex }) => (
              <li
                key={item.entity.id}
                className="bg-card border-border flex items-center gap-3 rounded-[20px] border px-3.5 py-3"
              >
                <IconBadge icon={Check} tone="success" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[15px] font-extrabold">
                    {describe(item).title}
                  </span>
                  <span className="text-muted-foreground block text-[13px] first-letter:uppercase">
                    {dayLabel(itinerary, dayIndex)}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        )}
      </BottomSheet>
      {editing && (
        <ItemEditor
          item={editing.item}
          onClose={() => setEditingId(null)}
          onSubmit={(item) => {
            const moved = item.date !== editing.item.date
            patch(item.entity.id, {
              item,
              ...(moved ? { dayIndex: suggestDayIndex(item, itinerary) } : {}),
            })
          }}
        />
      )}
    </>
  )
}

function addedTitle(added: PlacedItem[]): string {
  if (added.length > 1) return `${added.length} éléments ajoutés`
  switch (added[0]?.item.kind) {
    case 'accommodation':
      return 'Logement ajouté'
    case 'transport':
      return 'Trajet ajouté'
    default:
      return 'Activité ajoutée'
  }
}

function dayLabel(itinerary: DayItinerary[], index: number): string {
  const day = itinerary[index]
  if (!day) return `Jour ${index + 1}`
  return [`Jour ${index + 1}`, longDate(day.date), day.city]
    .filter(Boolean)
    .join(' · ')
}

/** Ce qu'on montre d'un élément pour le vérifier d'un coup d'œil. */
function describe(item: PhotoItem) {
  const { entity } = item
  const price = formatPrice(entity.price, entity.currency)
  switch (item.kind) {
    case 'accommodation': {
      const { checkIn, checkOut, address, bookingReference } = item.entity
      const nights = countNights(checkIn, checkOut)
      return {
        icon: BedDouble,
        tone: 'secondary' as const,
        eyebrow: 'Logement',
        title: item.entity.name,
        lines: [
          checkIn && checkOut
            ? `${formatDateRange(checkIn, checkOut, '→')}${nights ? ` · ${nights} nuit${nights > 1 ? 's' : ''}` : ''}`
            : undefined,
          address,
          [price, bookingReference && `Réf. ${bookingReference}`]
            .filter(Boolean)
            .join(' · '),
        ],
      }
    }
    case 'transport': {
      const transport = item.entity
      return {
        icon: TRANSPORT_ICONS[transport.type],
        tone: 'primary' as const,
        eyebrow: TRANSPORT_TYPE_LABELS[transport.type],
        title: transportRoute(transport),
        lines: [
          [
            item.date && longDate(item.date),
            [transport.departureTime, transport.arrivalTime]
              .filter(Boolean)
              .join(' → '),
          ]
            .filter(Boolean)
            .join(' · '),
          [transport.provider, transport.details].filter(Boolean).join(' · '),
          [
            price,
            transport.bookingReference && `Réf. ${transport.bookingReference}`,
          ]
            .filter(Boolean)
            .join(' · '),
        ],
      }
    }
    case 'activity':
      return {
        icon: ACTIVITY_ICONS[item.entity.type],
        tone: 'accent' as const,
        eyebrow: ACTIVITY_TYPE_LABELS[item.entity.type],
        title: item.entity.name,
        lines: [
          [item.date && longDate(item.date), item.entity.openAt]
            .filter(Boolean)
            .join(' · '),
          item.entity.address,
          price,
        ],
      }
  }
}

function ReviewCard({
  item,
  dayIndex,
  itinerary,
  note,
  onDayChange,
  onEdit,
  onRemove,
}: {
  item: PhotoItem
  dayIndex: number | null
  itinerary: DayItinerary[]
  note?: string
  onDayChange: (index: number) => void
  onEdit: () => void
  onRemove: () => void
}) {
  const { icon, tone, eyebrow, title, lines } = describe(item)
  const selectId = `photo-day-${item.entity.id}`
  return (
    <li className="bg-card border-border rounded-[20px] border p-3.5">
      <div className="flex items-start gap-3">
        <IconBadge icon={icon} tone={tone} size="lg" />
        <div className="min-w-0 flex-1">
          <p className="text-muted-foreground text-[11px] font-black tracking-[0.1em] uppercase">
            {eyebrow}
          </p>
          <p className="text-base leading-snug font-extrabold break-words">
            {title}
          </p>
          {lines.filter(Boolean).map((line) => (
            <p
              key={line}
              className="text-muted-foreground mt-0.5 text-[13px] leading-snug break-words"
            >
              {line}
            </p>
          ))}
        </div>
        <Button
          variant="ghost"
          size="icon-round"
          aria-label={`Retirer ${title}`}
          onClick={onRemove}
          className="-mt-1 -mr-1 shrink-0"
        >
          <X />
        </Button>
      </div>

      <label
        htmlFor={selectId}
        className="text-muted-foreground mt-3 block text-[13px] font-extrabold"
      >
        {item.kind === 'accommodation' ? 'Jour d’arrivée' : 'Journée'}
      </label>
      <select
        id={selectId}
        value={dayIndex ?? ''}
        aria-invalid={dayIndex === null || undefined}
        onChange={(event) => onDayChange(Number(event.target.value))}
        className="border-border-strong bg-background focus-visible:ring-ring/50 aria-invalid:border-destructive mt-1 h-12 w-full rounded-xl border px-3 text-base font-bold outline-none focus-visible:ring-[3px]"
      >
        {dayIndex === null && (
          <option value="" disabled>
            Choisir…
          </option>
        )}
        {itinerary.map((day, index) => (
          <option key={day.id} value={index}>
            {dayLabel(itinerary, index)}
          </option>
        ))}
      </select>

      {dayIndex === null && (
        <Warning>
          {item.date
            ? `Le ${longDate(item.date)} ne fait pas partie de ce voyage : choisissez une journée, ou vérifiez que le bon voyage est ouvert.`
            : 'Aucune date lisible sur la photo : choisissez la journée.'}
        </Warning>
      )}
      {note && <Warning>{note}</Warning>}

      <Button
        variant="soft"
        onClick={onEdit}
        className="mt-3 h-11 w-full rounded-xl text-[15px] font-extrabold"
      >
        <Pencil />
        Corriger
      </Button>
    </li>
  )
}

function Warning({ children }: { children: string }) {
  return (
    <p className="text-secondary-strong mt-2 flex items-start gap-1.5 text-[13px] leading-snug font-bold">
      <TriangleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden />
      {children}
    </p>
  )
}

function ErrorLine({ children }: { children: string }) {
  return (
    <p role="alert" className="text-destructive text-sm font-bold">
      {children}
    </p>
  )
}

/** Le formulaire d'édition habituel, avant même que l'élément soit ajouté. */
function ItemEditor({
  item,
  onClose,
  onSubmit,
}: {
  item: PhotoItem
  onClose: () => void
  onSubmit: (item: PhotoItem) => void
}) {
  const common = {
    open: true,
    onOpenChange: (open: boolean) => !open && onClose(),
    mode: 'edit' as const,
    description: 'Rien n’est ajouté au voyage avant votre validation.',
  }
  switch (item.kind) {
    case 'accommodation':
      return (
        <EntityEditSheet<Accommodation>
          {...common}
          title="Logement"
          schema={accommodationForm}
          value={item.entity}
          onSubmit={(entity) =>
            onSubmit({ ...item, entity, date: entity.checkIn || undefined })
          }
        />
      )
    case 'transport':
      return (
        <EntityEditSheet<Transport>
          {...common}
          title="Trajet"
          schema={transportForm}
          value={item.entity}
          onSubmit={(entity) => onSubmit({ ...item, entity })}
        />
      )
    case 'activity':
      return (
        <EntityEditSheet<Activity>
          {...common}
          title="Activité"
          schema={activityForm}
          value={item.entity}
          onSubmit={(entity) => onSubmit({ ...item, entity })}
        />
      )
  }
}
