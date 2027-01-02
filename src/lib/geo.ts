/** Point géographique, en degrés : latitude puis longitude. */
export type LatLng = readonly [number, number]

const EARTH_RADIUS_METERS = 6_371_000

/** Distance à vol d'oiseau entre deux points, en mètres (haversine). */
export function distanceMeters(from: LatLng, to: LatLng): number {
  const radians = (degrees: number) => (degrees * Math.PI) / 180
  const dLat = radians(to[0] - from[0])
  const dLng = radians(to[1] - from[1])
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(radians(from[0])) *
      Math.cos(radians(to[0])) *
      Math.sin(dLng / 2) ** 2
  return 2 * EARTH_RADIUS_METERS * Math.asin(Math.min(1, Math.sqrt(a)))
}

/** « 350 m », « 1,2 km », « 8 200 km » : pas plus précis que le GPS. */
export function formatDistance(meters: number): string {
  const rounded = Math.round(meters / 10) * 10
  if (rounded < 1000) return `${rounded} m`
  const km = meters / 1000
  return `${km.toLocaleString('fr-FR', {
    maximumFractionDigits: km < 10 ? 1 : 0,
  })} km`
}

/**
 * Au-delà, cadrer les deux points ne montrerait plus qu'un pays ou un
 * continent (voyage préparé depuis chez soi) : la carte reste sur le lieu.
 */
const SAME_VIEW_METERS = 100_000

export function fitsSameView(from: LatLng, to: LatLng): boolean {
  return distanceMeters(from, to) <= SAME_VIEW_METERS
}
