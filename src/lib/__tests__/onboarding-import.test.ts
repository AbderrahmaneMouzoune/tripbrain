import {
  identifyCsv,
  parseItineraryJson,
  recognizeFiles,
} from '@/components/onboarding/import-files'
import { buildShowcase } from '@/components/onboarding/showcase'
import { itinerary as demo } from '@/lib/itinerary-data'

const DAYS = 'id,date,city,title\nday-1,2027-01-01,Vienne,Vienne de nuit'
const ACTIVITIES = 'day_id,id,name,type\nday-1,a1,Graben,visit'
const TRANSPORTS = 'day_id,id,type,from,to\nday-1,t1,train,Vienne,Bratislava'
const file = (name: string, text: string) => new File([text], name)

describe('identifyCsv', () => {
  it('se fie aux colonnes', () => {
    expect(identifyCsv(DAYS)).toBe('days.csv')
    expect(identifyCsv(ACTIVITIES)).toBe('activities.csv')
    expect(identifyCsv(TRANSPORTS)).toBe('transports.csv')
    expect(identifyCsv('Jour;Lieu\n1;Rome')).toBeNull()
  })

  it('lit les points-virgules d’Excel en français, avec BOM', () => {
    expect(identifyCsv(`\uFEFF${DAYS.replaceAll(',', ';')}`)).toBe('days.csv')
  })
})

describe('recognizeFiles : CSV', () => {
  it('réunit les trois fichiers choisis ensemble, même renommés', async () => {
    const result = await recognizeFiles([
      file('transports 2.csv', TRANSPORTS),
      file('days (1).csv', DAYS),
      file('Sans titre.csv', ACTIVITIES),
    ])
    expect(result.kind).toBe('trip')
    if (result.kind !== 'trip') return
    expect(result.trip.itinerary[0].activities[0].name).toBe('Graben')
    expect(result.trip.itinerary[0].transport?.to).toBe('Bratislava')
  })

  it('les accepte l’un après l’autre, dans n’importe quel ordre', async () => {
    const first = await recognizeFiles([file('activities.csv', ACTIVITIES)])
    expect(first.kind).toBe('csv-incomplete')
    if (first.kind !== 'csv-incomplete') return
    const second = await recognizeFiles([file('days.csv', DAYS)], first.parts)
    expect(second.kind).toBe('csv-incomplete')
    if (second.kind !== 'csv-incomplete') return
    const third = await recognizeFiles(
      [file('transports.csv', TRANSPORTS)],
      second.parts,
    )
    expect(third.kind).toBe('trip')
  })

  it('laisse un CSV d’une autre forme à la lecture de programme', async () => {
    const result = await recognizeFiles([file('plan.csv', 'Jour,Lieu\n1,Rome')])
    expect(result.kind).toBe('other')
  })

  it('refuse un intrus ou un doublon parmi les trois', async () => {
    await expect(
      recognizeFiles([file('days.csv', DAYS), file('x.csv', 'a,b\n1,2')]),
    ).rejects.toThrow(/x\.csv.*pas reconnu/)
    await expect(
      recognizeFiles([file('days.csv', DAYS), file('days 2.csv', DAYS)]),
    ).rejects.toThrow(/Deux des fichiers/)
  })

  it('garde points-virgules et retours à la ligne dans les cellules', async () => {
    const result = await recognizeFiles([
      file(
        'days.csv',
        'id;date;city;notes\r\nday-1;2027-01-01;Vienne;"Ligne 1\nLigne 2; fin"\r\n',
      ),
      file('activities.csv', ACTIVITIES),
      file('transports.csv', TRANSPORTS),
    ])
    expect(result.kind === 'trip' && result.trip.itinerary[0].notes).toBe(
      'Ligne 1\nLigne 2; fin',
    )
  })
})

describe('recognizeFiles : Excel et mélanges', () => {
  const workbook = async (...sheets: string[]) => {
    const { Workbook } = await import('exceljs')
    const book = new Workbook()
    for (const name of sheets) {
      book.addWorksheet(name).addRows([
        ['id', 'date', 'city'],
        ['day-1', '2027-01-01', 'Vienne'],
      ])
    }
    return new File([await book.xlsx.writeBuffer()], 'voyage.xlsx')
  }

  it('lit un classeur TripBrain et laisse les autres au programme', async () => {
    const own = await workbook('Days', 'Activities', 'Transports')
    expect((await recognizeFiles([own])).kind).toBe('trip')
    expect((await recognizeFiles([await workbook('Planning')])).kind).toBe(
      'other',
    )
  })

  it('signale une feuille manquante ou un fichier abîmé', async () => {
    await expect(recognizeFiles([await workbook('Days')])).rejects.toThrow(
      /Activities/,
    )
    await expect(recognizeFiles([file('a.xlsx', 'oups')])).rejects.toThrow(
      /illisible/,
    )
  })

  it('refuse plusieurs fichiers qui ne vont pas ensemble', async () => {
    await expect(
      recognizeFiles([file('a.json', '{}'), file('days.csv', DAYS)]),
    ).rejects.toThrow(/un seul fichier/)
    expect((await recognizeFiles([file('a.pdf', '')])).kind).toBe('other')
  })
})

describe('parseItineraryJson', () => {
  it('lit un export TripBrain, titre compris', () => {
    const parsed = parseItineraryJson(
      JSON.stringify({ title: ' Japon ', itinerary: demo.slice(0, 2) }),
    )
    expect(parsed.title).toBe('Japon')
    expect(parsed.itinerary).toHaveLength(2)
  })

  it('refuse un fichier sans itinéraire ou vide', () => {
    expect(() => parseItineraryJson('{}')).toThrow(/itinerary manquant/)
    expect(() => parseItineraryJson('{"itinerary":[]}')).toThrow(
      /aucune journée/,
    )
    expect(() => parseItineraryJson('{oups')).toThrow(SyntaxError)
  })
})

describe('recognizeFiles : JSON', () => {
  it('lit directement un JSON au format de l’app', async () => {
    const result = await recognizeFiles([
      file(
        'voyage.JSON',
        JSON.stringify({ title: 'Japon', itinerary: demo.slice(0, 2) }),
      ),
    ])
    expect(result.kind === 'trip' && result.trip.title).toBe('Japon')
  })

  it('laisse un JSON d’une autre forme à la lecture de programme', async () => {
    for (const text of ['{"days":[]}', '[1]']) {
      expect((await recognizeFiles([file('a.json', text)])).kind).toBe('other')
    }
  })

  it('refuse un JSON abîmé ou sans journée', async () => {
    await expect(recognizeFiles([file('a.json', '{oups')])).rejects.toThrow(
      SyntaxError,
    )
    await expect(
      recognizeFiles([file('a.json', '{"itinerary":[]}')]),
    ).rejects.toThrow(/aucune journée/)
  })
})

describe('buildShowcase', () => {
  it('tire les cartes d’accueil du voyage d’exemple', () => {
    const showcase = buildShowcase(demo)
    expect(showcase.day?.stepCount).toBeGreaterThan(0)
    expect(showcase.transport).toMatchObject({ type: 'plane' })
    expect(showcase.transport!.from.length).toBeLessThanOrEqual(14)
    expect(showcase.stay?.address).not.toContain(',')
  })

  it('n’invente rien quand le voyage est vide', () => {
    expect(buildShowcase([])).toEqual({
      day: null,
      transport: null,
      stay: null,
    })
  })
})
