import type { DayItinerary } from '@/lib/itinerary-data'
import { findStay } from '@/components/day/day-logic'
import { fitWithin } from '@/lib/generator/photo-files'
import {
  photoRequestSchema,
  planAdditions,
  readPhotoFindings,
  suggestDayIndex,
  toPhotoItem,
  type PhotoItem,
} from '@/lib/generator/photo-import'
import { buildPhotoPrompt } from '@/lib/generator/photo-prompt'

function day(date: string, extra: Partial<DayItinerary> = {}): DayItinerary {
  return {
    id: `day-${date}`,
    date,
    dayNumber: 1,
    city: 'Vienne',
    title: date,
    activities: [],
    coordinates: [0, 0],
    ...extra,
  }
}

function hotel(name: string, checkIn: string, checkOut: string) {
  return {
    id: `acc-${name}-${checkIn}`,
    name,
    address: '',
    bookingUrl: '',
    checkIn,
    checkOut,
  }
}

function read(...items: object[]): PhotoItem[] {
  return readPhotoFindings(JSON.stringify({ items }))!.map(toPhotoItem)
}

const VIENNA = {
  kind: 'accommodation',
  name: 'MEININGER Hotel Wien Downtown Sissi',
  address: 'Schiffamtsgasse 15, 02. Leopoldstadt, 1020 Vienna, Austria',
  checkIn: '2027-01-01',
  checkOut: '2027-01-04',
  booked: true,
}
const TRIP = [
  '2026-12-31',
  '2027-01-01',
  '2027-01-02',
  '2027-01-03',
  '2027-01-04',
].map((date) => day(date))

describe('readPhotoFindings', () => {
  it('lit une réservation entourée de texte', () => {
    const findings = readPhotoFindings(
      `Voici :\n${JSON.stringify({ items: [VIENNA] })}`,
    )
    expect(findings).toHaveLength(1)
    expect(findings![0]).toMatchObject({ checkIn: '2027-01-01', booked: true })
  })

  it('distingue « rien trouvé » d’une réponse illisible ou coupée', () => {
    expect(readPhotoFindings('{"items":[]}')).toEqual([])
    expect(readPhotoFindings('Désolé.')).toBeNull()
    expect(readPhotoFindings('{"autre":1}')).toBeNull()
    expect(
      readPhotoFindings('{"items":[{"kind":"activity","name":"Mus'),
    ).toBeNull()
  })

  it('oublie un champ illisible sans perdre l’élément', () => {
    const [finding] = readPhotoFindings(
      JSON.stringify({
        items: [
          {
            ...VIENNA,
            checkOut: '4 janvier',
            price: '210 €',
            address: null,
            bookingUrl: 'javascript:alert(1)',
          },
        ],
      }),
    )!
    expect(finding).toMatchObject({ name: VIENNA.name })
    expect(finding).not.toHaveProperty('checkOut', '4 janvier')
    const item = toPhotoItem(finding)
    expect(item.entity).toMatchObject({
      checkOut: '2027-01-02',
      address: '',
      bookingUrl: '',
    })
    expect(item.entity).not.toHaveProperty('price')
  })

  it('écarte un élément inconnu sans emporter les autres', () => {
    expect(read({ kind: 'passport', name: 'X' }, VIENNA)).toHaveLength(1)
  })
})

describe('suggestDayIndex', () => {
  it('range un hébergement à son jour d’arrivée', () => {
    expect(suggestDayIndex(read(VIENNA)[0], TRIP)).toBe(1)
  })

  it('accepte une arrivée antérieure au voyage si le séjour le couvre', () => {
    expect(suggestDayIndex(read(VIENNA)[0], TRIP.slice(2))).toBe(0)
  })

  it('ne range jamais une date hors du voyage, même depuis une journée', () => {
    const [item] = read({ ...VIENNA, checkIn: '2027-02-01', checkOut: null })
    expect(suggestDayIndex(item, TRIP, 2)).toBeNull()
  })

  it('sans date, retient la journée d’où l’on vient', () => {
    const [item] = read({ kind: 'activity', type: 'visit', name: 'Albertina' })
    expect(suggestDayIndex(item, TRIP, 2)).toBe(2)
    expect(suggestDayIndex(item, TRIP)).toBeNull()
  })
})

describe('planAdditions', () => {
  it('fait dormir au bon endroit les trois nuits de la réservation', () => {
    const { itinerary, notes } = planAdditions(TRIP, [
      { item: read(VIENNA)[0], dayIndex: 1 },
    ])
    expect(notes).toEqual({})
    expect(
      itinerary.map((_, index) => findStay(itinerary, index)?.night ?? null),
    ).toEqual([null, 1, 2, 3, null])
    expect(itinerary[1].accommodation).toMatchObject({
      status: 'booked',
      source: 'ai',
    })
    expect(TRIP[1].accommodation).toBeUndefined()
  })

  it('remplace l’ancien hôtel sur toutes les nuits couvertes, et le dit', () => {
    const trip = TRIP.map((current, index) =>
      index === 0
        ? current
        : {
            ...current,
            accommodation: hotel('Hôtel Alt', current.date, '2027-01-05'),
          },
    )
    const [item] = read(VIENNA)
    const { itinerary, notes } = planAdditions(trip, [{ item, dayIndex: 1 }])
    expect(itinerary.map((current) => current.accommodation?.name)).toEqual([
      undefined,
      VIENNA.name,
      undefined,
      undefined,
      'Hôtel Alt',
    ])
    expect(notes[item.entity.id]).toBe('Remplace « Hôtel Alt ».')
  })

  it('ne vide pas les autres nuits quand les dates lues sont hors voyage', () => {
    const trip = TRIP.map((current) => ({
      ...current,
      accommodation: hotel('Hôtel Alt', current.date, current.date),
    }))
    const [item] = read({
      ...VIENNA,
      checkIn: '2028-01-01',
      checkOut: '2028-01-04',
    })
    const { itinerary } = planAdditions(trip, [{ item, dayIndex: 1 }])
    expect(itinerary.filter((current) => current.accommodation)).toHaveLength(5)
  })

  it('complète un hôtel déjà prévu sans perdre ce qu’on y avait mis', () => {
    const trip = TRIP.map((current, index) =>
      index === 1
        ? {
            ...current,
            accommodation: {
              ...hotel(VIENNA.name.toLowerCase(), '2027-01-01', '2027-01-02'),
              bookingUrl: 'https://example.com',
              images: ['a.jpg'],
            },
          }
        : current,
    )
    const [item] = read(VIENNA)
    const { itinerary, notes } = planAdditions(trip, [{ item, dayIndex: 1 }])
    expect(itinerary[1].accommodation).toMatchObject({
      id: trip[1].accommodation!.id,
      bookingUrl: 'https://example.com',
      images: ['a.jpg'],
      checkOut: '2027-01-04',
      address: VIENNA.address,
    })
    expect(notes[item.entity.id]).toMatch(/^Complète/)
  })

  it('garde les deux vols d’une correspondance', () => {
    const items = read(
      {
        kind: 'transport',
        type: 'plane',
        from: 'Paris',
        to: 'Munich',
        date: '2027-01-01',
      },
      {
        kind: 'transport',
        type: 'plane',
        from: 'Munich',
        to: 'Vienne',
        date: '2027-01-01',
        departureTime: '12:10',
        arrivalTime: '13:15',
        seat: '12F',
      },
    )
    const { itinerary, notes } = planAdditions(
      TRIP,
      items.map((item) => ({ item, dayIndex: 1 })),
    )
    expect(itinerary[1].transport).toMatchObject({ to: 'Munich' })
    expect(itinerary[1].activities).toHaveLength(1)
    expect(itinerary[1].activities[0]).toMatchObject({
      name: 'Munich → Vienne',
      type: 'transport',
      description: '12:10 → 13:15 · place 12F',
    })
    expect(Object.keys(notes)).toEqual([items[1].entity.id])
  })

  it('date un hébergement sans dates d’après la journée choisie', () => {
    const [item] = read({ kind: 'accommodation', name: 'Chez Anna' })
    const { itinerary } = planAdditions(TRIP, [{ item, dayIndex: 2 }])
    expect(itinerary[2].accommodation).toMatchObject({
      checkIn: '2027-01-02',
      checkOut: '2027-01-03',
    })
  })
})

describe('requête', () => {
  it('n’accepte que des JPEG en base64, quatre au maximum', () => {
    const photo = '/9j/4AAQ'
    expect(photoRequestSchema.safeParse({ photos: [photo] }).success).toBe(true)
    expect(
      photoRequestSchema.safeParse({ photos: Array(5).fill(photo) }).success,
    ).toBe(false)
    expect(photoRequestSchema.safeParse({ photos: [] }).success).toBe(false)
    expect(
      photoRequestSchema.safeParse({ photos: ['iVBORw0KGgo='] }).success,
    ).toBe(false)
  })

  it('joint les photos et donne les dates du voyage', () => {
    const prompt = buildPhotoPrompt(
      {
        photos: ['/9j/a', '/9j/b'],
        trip: { start: '2026-12-31', end: '2027-01-04' },
      },
      '2026-11-02',
    )
    expect(prompt.images).toHaveLength(2)
    expect(prompt.user).toContain('du 2026-12-31 au 2027-01-04')
  })

  it('réduit sans déformer ni agrandir', () => {
    expect(fitWithin(923, 2000, 1000)).toEqual({ width: 462, height: 1000 })
    expect(fitWithin(400, 300, 1000)).toEqual({ width: 400, height: 300 })
  })
})
