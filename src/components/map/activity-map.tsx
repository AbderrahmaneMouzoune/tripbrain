'use client'

import { useEffect, useRef, useState } from 'react'
import type { LayerGroup, Map as LeafletMap } from 'leaflet'
import { LocateFixed, Maximize2 } from 'lucide-react'
import { locationProblem, useUserPosition } from '@/hooks/use-user-position'
import { distanceMeters, fitsSameView, formatDistance } from '@/lib/geo'
import { openNativeSettings } from '@/lib/native-app'
import { USER_PIN_HTML, pinHtml } from '@/components/map/trip-leaflet'

type Leaflet = typeof import('leaflet')

/**
 * Aperçu de carte d'une fiche : le lieu, notre position et la distance entre
 * les deux. L'aperçu est figé, pour ne pas retenir le doigt qui fait défiler
 * la fiche ; le toucher ouvre la vraie carte.
 */
export function ActivityMap({
  coordinates,
  label,
  name,
  onOpen,
}: {
  coordinates: [number, number]
  /** Numéro de l'étape dans la journée, comme sur la carte. */
  label: string
  name: string
  onOpen: () => void
}) {
  const containerRef = useRef<HTMLDivElement>(null)
  const [leaflet, setLeaflet] = useState<{
    L: Leaflet
    map: LeafletMap
    pins: LayerGroup
  } | null>(null)
  const { position, locating, locate } = useUserPosition('activity', {
    auto: true,
  })
  const [problem, setProblem] = useState<ReturnType<
    typeof locationProblem
  > | null>(null)
  const [lat, lng] = coordinates

  useEffect(() => {
    let cancelled = false
    let map: LeafletMap | null = null
    const init = async () => {
      const L = (await import('leaflet')).default
      await import('leaflet/dist/leaflet.css')
      if (cancelled || !containerRef.current) return
      map = L.map(containerRef.current, {
        zoomControl: false,
        attributionControl: false,
        dragging: false,
        touchZoom: false,
        doubleClickZoom: false,
        scrollWheelZoom: false,
        boxZoom: false,
        keyboard: false,
      })
      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 19,
      }).addTo(map)
      setLeaflet({ L, map, pins: L.layerGroup().addTo(map) })
    }
    // Hors ligne au premier affichage, la fiche se passe de carte.
    void init().catch(() => {})
    return () => {
      cancelled = true
      map?.remove()
      setLeaflet(null)
    }
  }, [])

  useEffect(() => {
    if (!leaflet) return
    const { L, map, pins } = leaflet
    const place: [number, number] = [lat, lng]
    const addPin = (point: [number, number], html: string, zIndex: number) =>
      L.marker(point, {
        icon: L.divIcon({
          className: '',
          html,
          iconSize: [44, 44],
          iconAnchor: [22, 22],
        }),
        interactive: false,
        keyboard: false,
        zIndexOffset: zIndex,
      }).addTo(pins)

    // La vue d'abord : Leaflet ne place un repère que sur une carte cadrée.
    if (position && fitsSameView(position, place)) {
      map.fitBounds(L.latLngBounds([place, position]), {
        padding: [36, 36],
        maxZoom: 16,
        animate: false,
      })
    } else {
      map.setView(place, 15, { animate: false })
    }
    pins.clearLayers()
    addPin(place, pinHtml(label, 'primary'), 1000)
    if (position) addPin(position, USER_PIN_HTML, 0)
  }, [leaflet, lat, lng, label, position])

  const distance = position
    ? formatDistance(distanceMeters(position, [lat, lng]))
    : null

  const handleLocate = async () => {
    setProblem(null)
    const outcome = await locate()
    if (outcome !== 'granted') setProblem(locationProblem(outcome))
  }

  return (
    <section
      aria-label="Situer l’activité"
      className="bg-card border-border mt-2 overflow-hidden rounded-[18px] border"
    >
      <div className="relative isolate h-44">
        <div className="tb-map bg-muted absolute inset-0 z-0" aria-hidden>
          <div ref={containerRef} className="bg-muted h-full w-full" />
        </div>
        <button
          type="button"
          onClick={onOpen}
          aria-label={`Voir ${name || 'l’activité'} sur la carte`}
          className="focus-visible:ring-ring/50 absolute inset-0 z-10 outline-none focus-visible:ring-[3px] focus-visible:ring-inset"
        >
          <span
            aria-hidden
            className="bg-card text-primary absolute top-2.5 right-2.5 flex size-9 items-center justify-center rounded-xl shadow-md"
          >
            <Maximize2 className="size-[18px]" />
          </span>
        </button>
        <a
          href="https://www.openstreetmap.org/copyright"
          target="_blank"
          rel="noopener noreferrer"
          className="bg-card/75 text-muted-foreground absolute bottom-1.5 left-1.5 z-20 rounded-md px-1.5 py-0.5 text-[10px] font-bold"
        >
          © OpenStreetMap
        </a>
      </div>
      <div className="flex min-h-12 items-center justify-between gap-2 py-1 pr-1.5 pl-3.5">
        <p role="status" className="text-sm leading-[19px] font-bold">
          {problem ? (
            problem.text
          ) : distance ? (
            <>
              À <span className="font-black">{distance}</span> de vous
              <span className="text-muted-foreground"> à vol d’oiseau</span>
            </>
          ) : (
            <span className="text-muted-foreground">
              Et vous, où êtes-vous ?
            </span>
          )}
        </p>
        {problem?.settings ? (
          <button
            type="button"
            onClick={() => {
              setProblem(null)
              openNativeSettings()
            }}
            className="text-primary min-h-11 shrink-0 px-2 text-[15px] font-extrabold"
          >
            Ouvrir les réglages
          </button>
        ) : (
          <button
            type="button"
            onClick={() => void handleLocate()}
            disabled={locating}
            className="text-primary flex min-h-11 shrink-0 items-center gap-1.5 px-2 text-[15px] font-extrabold disabled:opacity-60"
          >
            <LocateFixed
              className={
                locating ? 'animate-shimmer-soft size-[18px]' : 'size-[18px]'
              }
              aria-hidden
            />
            {position ? 'Actualiser' : 'Me situer'}
          </button>
        )}
      </div>
    </section>
  )
}
