import { distanceMeters, fitsSameView, formatDistance } from '@/lib/geo'

const BUND: [number, number] = [31.2397, 121.4903]
const YU_GARDEN: [number, number] = [31.2272, 121.4921]
const PARIS: [number, number] = [48.8566, 2.3522]

describe('distanceMeters', () => {
  it('mesure à vol d’oiseau, dans les deux sens', () => {
    expect(distanceMeters(BUND, BUND)).toBe(0)
    const meters = distanceMeters(BUND, YU_GARDEN)
    expect(meters).toBeGreaterThan(1380)
    expect(meters).toBeLessThan(1420)
    expect(distanceMeters(YU_GARDEN, BUND)).toBeCloseTo(meters)
  })

  it('passe par le plus court autour de l’antiméridien', () => {
    expect(distanceMeters([0, 179.9], [0, -179.9])).toBeLessThan(23_000)
  })
})

describe('formatDistance', () => {
  // Intl sépare les milliers d'une espace fine insécable.
  const plain = (meters: number) =>
    formatDistance(meters).replace(/[\u202f\u00a0]/g, ' ')

  it('arrondit selon l’éloignement', () => {
    expect(plain(3)).toBe('0 m')
    expect(plain(347)).toBe('350 m')
    expect(plain(997)).toBe('1 km')
    expect(plain(1240)).toBe('1,2 km')
    expect(plain(12_400)).toBe('12 km')
    expect(plain(9_262_000)).toBe('9 262 km')
  })
})

describe('fitsSameView', () => {
  it('garde les deux points à l’écran seulement quand ils sont proches', () => {
    expect(fitsSameView(BUND, YU_GARDEN)).toBe(true)
    expect(fitsSameView(PARIS, BUND)).toBe(false)
  })
})
