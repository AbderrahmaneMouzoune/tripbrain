'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import {
  ChevronLeft,
  ChevronRight,
  LocateFixed,
  Navigation,
} from 'lucide-react'
import { trackEvent } from '@/lib/analytics/client'
import {
  getNativeApp,
  isInsideNativeApp,
  isNativeApp,
  openNativeSettings,
  triggerHaptic,
} from '@/lib/native-app'
import { useTrip } from '@/components/app/trip-provider'
import { useAppNav } from '@/components/app/navigation'
import { Button } from '@/components/ui/button'
import {
  ACTIVITY_TYPE_LABELS,
  cityStops,
  directionsUrl,
  findNextActivity,
  formatDateRange,
  formatDuration,
  longDate,
} from '@/components/day/day-logic'
import { Pill, openDirections, useApplePlatform } from '@/components/day/day-ui'
// Leaflet lui-même n'est chargé que dans le navigateur, par `TripLeaflet`,
// à l'ouverture de la carte (import dynamique dans un effet).
import {
  TripLeaflet,
  placedActivities,
  type MapScope,
} from '@/components/map/trip-leaflet'

/**
 * Activité à montrer à l'ouverture de l'onglet Carte (« Voir sur la carte »
 * depuis une fiche). Lue une fois par la carte, puis oubliée.
 */
let pendingFocus: { dayIndex: number; activityId: string } | null = null
export function focusActivityOnMap(dayIndex: number, activityId: string) {
  pendingFocus = { dayIndex, activityId }
}

type Placed = ReturnType<typeof placedActivities>[number]

/** Repère montré d'office : la prochaine étape localisée, sinon la première. */
function defaultPlaced(
  day: Parameters<typeof placedActivities>[0],
  placed: Placed[],
): Placed | undefined {
  if (!day) return undefined
  const next = findNextActivity(day)
  return placed.find((p) => p.activity.id === next?.activity.id) ?? placed[0]
}

/** Onglet Carte : la journée ou tout le voyage, en plein écran. */
export function MapView(_props: {}) {
  const { itinerary } = useTrip()
  const { selectedDay, selectDay, push } = useAppNav()
  const apple = useApplePlatform()
  const index = Math.min(Math.max(selectedDay, 0), itinerary.length - 1)
  const day = itinerary[index]

  const [scope, setScope] = useState<MapScope>('day')
  const [selectedActivityId, setSelectedActivityId] = useState<string | null>(
    () => {
      const focus = pendingFocus
      pendingFocus = null
      return focus?.activityId ?? null
    },
  )
  const stops = useMemo(() => cityStops(itinerary), [itinerary])
  const currentStop = stops.findIndex(
    (stop) => index >= stop.startIndex && index <= stop.endIndex,
  )
  const [selectedStop, setSelectedStop] = useState<number | null>(null)

  const [position, setPosition] = useState<[number, number] | null>(null)
  const [recenterToken, setRecenterToken] = useState(0)
  const [locating, setLocating] = useState(false)
  const [message, setMessage] = useState<{
    text: string
    /** App native : bouton vers les réglages, seuls à rendre la position. */
    settings?: boolean
  } | null>(null)
  const messageTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const placed = placedActivities(day)

  // À chaque journée, on sélectionne la prochaine étape localisée (ou la
  // première) — sauf si une fiche vient de demander une activité précise.
  const lastDay = useRef<string | null>(null)
  useEffect(() => {
    if (!day) return
    const dayChanged = lastDay.current !== null && lastDay.current !== day.id
    lastDay.current = day.id
    const stillPlaced = placed.some((p) => p.activity.id === selectedActivityId)
    if (stillPlaced && !dayChanged) return
    setSelectedActivityId(defaultPlaced(day, placed)?.activity.id ?? null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [day?.id, placed.length])

  useEffect(() => {
    if (scope === 'trip') setSelectedStop(currentStop >= 0 ? currentStop : 0)
  }, [scope, currentStop])

  useEffect(
    () => () => {
      if (messageTimer.current) clearTimeout(messageTimer.current)
    },
    [],
  )

  if (!day) return null

  const showMessage = (text: string, settings = false) => {
    if (messageTimer.current) clearTimeout(messageTimer.current)
    setMessage({ text, settings })
    // Le temps de lire, et de viser le bouton quand il y en a un.
    messageTimer.current = setTimeout(
      () => setMessage(null),
      settings ? 7000 : 4000,
    )
  }

  const locate = () => {
    if (!('geolocation' in navigator)) {
      trackEvent('location_requested', { outcome: 'unavailable' })
      showMessage('Position indisponible sur cet appareil')
      return
    }
    setLocating(true)
    navigator.geolocation.getCurrentPosition(
      (result) => {
        setLocating(false)
        setPosition([result.coords.latitude, result.coords.longitude])
        setRecenterToken((token) => token + 1)
        trackEvent('location_requested', { outcome: 'granted' })
      },
      (error) => {
        setLocating(false)
        const denied = error.code === error.PERMISSION_DENIED
        trackEvent('location_requested', {
          outcome: denied ? 'denied' : 'unavailable',
        })
        if (!denied) {
          showMessage('Position introuvable pour le moment')
        } else if (isInsideNativeApp()) {
          // Dans l'app, l'autorisation se rend dans les réglages du téléphone.
          showMessage(
            getNativeApp()?.platform === 'ios'
              ? 'Autorisez la localisation dans Réglages → TripBrain'
              : 'Autorisez la localisation dans les réglages de TripBrain',
            isNativeApp(),
          )
        } else {
          showMessage('Accès à la position refusé dans le navigateur')
        }
      },
      { enableHighAccuracy: true, timeout: 10_000, maximumAge: 60_000 },
    )
  }

  const goToDay = (target: number) => {
    if (target < 0 || target >= itinerary.length) return
    selectDay(target, 'map')
  }

  const previous = itinerary[index - 1]
  const following = itinerary[index + 1]

  // La fiche du repère se dessine dès le premier rendu : attendre l'effet
  // ci-dessus pour connaître la sélection la faisait surgir une image plus
  // tard, et le bouton « ma position » sautait de 130 px vers le haut — à
  // l'ouverture de l'onglet comme à chaque changement de jour.
  const selected =
    scope === 'day'
      ? (placed.find((p) => p.activity.id === selectedActivityId) ??
        defaultPlaced(day, placed))
      : undefined
  // Même chose pour « Tout le voyage » : sans étape choisie, celle du jour.
  const effectiveStop =
    scope === 'trip'
      ? (selectedStop ?? (currentStop >= 0 ? currentStop : 0))
      : selectedStop
  const stop =
    scope === 'trip' && effectiveStop !== null
      ? stops[effectiveStop]
      : undefined

  return (
    <div className="fixed inset-x-0 top-0 bottom-[calc(84px+var(--safe-bottom))] z-0">
      <TripLeaflet
        className="absolute inset-0"
        itinerary={itinerary}
        dayIndex={index}
        scope={scope}
        selectedActivityId={selected?.activity.id ?? selectedActivityId}
        selectedStop={effectiveStop}
        onSelectActivity={setSelectedActivityId}
        onSelectStop={(stopIndex) => {
          setSelectedStop(stopIndex)
          const target = stops[stopIndex]
          if (target) selectDay(target.startIndex, 'map')
        }}
        onSelectStay={() => push({ kind: 'accommodation', dayIndex: index })}
        userPosition={position}
        recenterToken={recenterToken}
      />

      <div className="absolute inset-x-3 top-[calc(var(--safe-top)+12px)] z-[1000] mx-auto flex max-w-xl flex-col gap-2">
        <div className="bg-card border-border flex items-center gap-1 rounded-[20px] border p-1 shadow-[0_4px_14px_rgb(14_26_58/0.12)]">
          <button
            type="button"
            onClick={() => goToDay(index - 1)}
            disabled={!previous}
            aria-label={
              previous
                ? `Jour précédent : ${longDate(previous.date)}`
                : 'Premier jour'
            }
            className="bg-background pressable flex size-11 shrink-0 items-center justify-center rounded-2xl disabled:opacity-40"
          >
            <ChevronLeft className="size-5" aria-hidden />
          </button>
          <div className="min-w-0 flex-1 text-center" aria-live="polite">
            <p className="truncate text-base leading-5 font-black">
              Jour {index + 1} · {day.city}
            </p>
            <p className="text-muted-foreground truncate text-xs font-extrabold first-letter:uppercase">
              {longDate(day.date)} · {day.activities.length} étape
              {day.activities.length > 1 ? 's' : ''}
            </p>
          </div>
          <button
            type="button"
            onClick={() => goToDay(index + 1)}
            disabled={!following}
            aria-label={
              following
                ? `Jour suivant : ${longDate(following.date)}`
                : 'Dernier jour'
            }
            className="bg-background pressable flex size-11 shrink-0 items-center justify-center rounded-2xl disabled:opacity-40"
          >
            <ChevronRight className="size-5" aria-hidden />
          </button>
        </div>
        <div
          role="radiogroup"
          aria-label="Étendue de la carte"
          className="bg-muted flex gap-1 self-start rounded-[14px] p-1 shadow-[0_2px_8px_rgb(14_26_58/0.1)]"
        >
          {(
            [
              { value: 'day', label: 'Jour' },
              { value: 'trip', label: 'Tout le voyage' },
            ] as const
          ).map((option) => {
            const active = scope === option.value
            return (
              <button
                key={option.value}
                type="button"
                role="radio"
                aria-checked={active}
                onClick={() => {
                  if (active) return
                  triggerHaptic('selection')
                  setScope(option.value)
                }}
                className={
                  active
                    ? 'bg-card text-primary-strong pressable h-9 rounded-[11px] px-4 text-sm font-black shadow-[0_1px_3px_rgb(14_26_58/0.16)]'
                    : 'text-muted-foreground pressable h-9 rounded-[11px] px-3.5 text-sm font-extrabold'
                }
              >
                {option.label}
              </button>
            )
          })}
        </div>
      </div>

      <div className="pointer-events-none absolute inset-x-3 bottom-3 z-[1000] mx-auto flex max-w-xl flex-col gap-2">
        {message && (
          <div
            role="status"
            className={
              message.settings
                ? 'bg-ink text-ink-foreground animate-pop pointer-events-auto flex items-center gap-2 self-center rounded-[20px] py-1.5 pr-1.5 pl-4 text-sm font-extrabold'
                : 'bg-ink text-ink-foreground animate-pop self-center rounded-full px-4 py-2 text-sm font-extrabold'
            }
          >
            <span>{message.text}</span>
            {message.settings && (
              <button
                type="button"
                onClick={() => {
                  setMessage(null)
                  openNativeSettings()
                }}
                className="bg-ink-foreground text-ink pressable min-h-9 shrink-0 rounded-full px-3 text-[13px] font-black"
              >
                Ouvrir les réglages
              </button>
            )}
          </div>
        )}
        <div className="flex items-end justify-between">
          <a
            href="https://www.openstreetmap.org/copyright"
            target="_blank"
            rel="noopener noreferrer"
            className="bg-card/75 text-muted-foreground pointer-events-auto rounded-md px-1.5 py-0.5 text-[10px] font-bold"
          >
            © OpenStreetMap
          </a>
          <Button
            variant="outline"
            size="icon-round"
            onClick={locate}
            disabled={locating}
            aria-label="Afficher ma position"
            className="border-border bg-card text-primary pointer-events-auto shadow-md"
          >
            <LocateFixed className={locating ? 'animate-shimmer-soft' : ''} />
          </Button>
        </div>

        {scope === 'day' && selected && (
          <section
            // Une fiche neuve par jour : l'entrée animée (`animate-rise`, en
            // transform et opacité seulement) rejoue à chaque changement de
            // jour, sans que la place de la fiche disparaisse entre deux.
            key={day.id}
            aria-label="Repère sélectionné"
            className="bg-card border-border animate-rise pointer-events-auto rounded-[22px] border p-3.5 shadow-[0_8px_24px_rgb(14_26_58/0.16)]"
          >
            <div className="flex items-center gap-3">
              <span
                aria-hidden
                className="bg-secondary text-secondary-foreground flex size-10 shrink-0 items-center justify-center rounded-full text-[17px] font-black"
              >
                {selected.index + 1}
              </span>
              <div className="min-w-0 flex-1">
                <h2 className="truncate text-lg leading-6 font-black">
                  {selected.activity.name}
                </h2>
                <p className="text-muted-foreground truncate text-[13px] font-bold">
                  {[
                    ACTIVITY_TYPE_LABELS[selected.activity.type],
                    formatDuration(selected.activity.duration),
                    selected.activity.openAt,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </p>
              </div>
              {selected.activity.reservationRequired && (
                <Pill tone="secondary" className="text-[11px]">
                  Réservation
                </Pill>
              )}
            </div>
            <div className="mt-3 flex gap-2">
              <Button
                variant="outline"
                size="lg2"
                className="flex-1 px-2"
                onClick={() =>
                  push({
                    kind: 'activity',
                    dayIndex: index,
                    activityId: selected.activity.id,
                  })
                }
              >
                Voir plus d’infos
              </Button>
              <Button asChild size="lg2" className="flex-1 px-2">
                <a
                  href={directionsUrl(selected.activity, apple) ?? undefined}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={(event) =>
                    openDirections(event, 'activity', 'map', selected.activity)
                  }
                >
                  <Navigation className="size-[18px]" aria-hidden />Y aller
                </a>
              </Button>
            </div>
          </section>
        )}

        {scope === 'day' && placed.length === 0 && (
          <section className="bg-card border-border pointer-events-auto rounded-[22px] border p-3.5 shadow-[0_8px_24px_rgb(14_26_58/0.16)]">
            <p className="text-[15px] font-extrabold">
              Aucune activité localisée ce jour
            </p>
            <p className="text-muted-foreground text-[13px]">
              Ajoutez des coordonnées à une activité pour la voir ici.
            </p>
            <Button
              variant="outline"
              size="lg2"
              className="mt-3 w-full"
              onClick={() => push({ kind: 'day', dayIndex: index })}
            >
              Voir la journée
            </Button>
          </section>
        )}

        {stop && effectiveStop !== null && (
          <section
            aria-label="Étape sélectionnée"
            className="bg-card border-border animate-rise pointer-events-auto rounded-[22px] border p-3.5 shadow-[0_8px_24px_rgb(14_26_58/0.16)]"
          >
            <div className="flex items-center gap-3">
              <span
                aria-hidden
                className="bg-secondary text-secondary-foreground flex size-10 shrink-0 items-center justify-center rounded-full text-[17px] font-black"
              >
                {effectiveStop + 1}
              </span>
              <div className="min-w-0 flex-1">
                <h2 className="truncate text-lg leading-6 font-black">
                  {stop.city}
                </h2>
                <p className="text-muted-foreground truncate text-[13px] font-bold">
                  {stop.startIndex === stop.endIndex
                    ? `Jour ${stop.startIndex + 1}`
                    : `Jours ${stop.startIndex + 1} à ${stop.endIndex + 1}`}{' '}
                  ·{' '}
                  {formatDateRange(
                    itinerary[stop.startIndex].date,
                    itinerary[stop.endIndex].date,
                  )}
                </p>
              </div>
            </div>
            <div className="mt-3 flex gap-2">
              <Button
                variant="outline"
                size="lg2"
                className="flex-1 px-2"
                onClick={() => push({ kind: 'day', dayIndex: stop.startIndex })}
              >
                Voir plus d’infos
              </Button>
              <Button
                size="lg2"
                className="flex-1 px-2"
                onClick={() => {
                  selectDay(stop.startIndex, 'map')
                  setScope('day')
                }}
              >
                Voir les étapes
              </Button>
            </div>
          </section>
        )}
      </div>
    </div>
  )
}
