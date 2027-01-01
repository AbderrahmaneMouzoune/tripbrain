/**
 * Reconnaissance et lecture des fichiers d'itinéraire, sans rien enregistrer.
 *
 * Tous les points d'entrée (programme existant, fichier TripBrain, « Ouvrir
 * avec ») passent par `recognizeFiles` : un même fichier donne le même
 * résultat quel que soit l'écran où il est choisi. L'écran montre ensuite
 * l'aperçu et décide d'enregistrer ou non.
 */

import { csvHeaders, MissingSheetError } from '@/lib/importItinerary'
import type { DayItinerary } from '@/lib/itinerary-data'
import type { TripSource } from '@/lib/trips'

/** Formats acceptés par le sélecteur de fichiers (identique à l'ancien accueil). */
export const ITINERARY_FILE_ACCEPT =
  '.json,.xlsx,.csv,application/json,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv'

/** Les trois fichiers d'un voyage en CSV, sous leur nom de référence. */
export const REQUIRED_CSV_FILES = [
  'days.csv',
  'activities.csv',
  'transports.csv',
] as const

export type CsvName = (typeof REQUIRED_CSV_FILES)[number]

/** Les CSV d'un voyage déjà reçus, en attendant les autres. */
export type CsvParts = Partial<Record<CsvName, File>>

export type FileFormat = 'json' | 'xlsx' | 'csv'

export interface CsvChecklistItem {
  name: CsvName
  found: boolean
}

const extensionOf = (name: string) =>
  name.toLowerCase().match(/\.([a-z0-9]+)$/)?.[1] ?? ''

export function csvChecklist(parts: CsvParts): CsvChecklistItem[] {
  return REQUIRED_CSV_FILES.map((name) => ({
    name,
    found: Boolean(parts[name]),
  }))
}

/** Format à mesurer quand la lecture de ces fichiers échoue. */
export function formatOf(files: readonly File[]): FileFormat | null {
  const extension = extensionOf(files[0]?.name ?? '')
  return extension === 'json' || extension === 'xlsx' || extension === 'csv'
    ? extension
    : null
}

/**
 * Lequel des trois CSV est-ce ? Les colonnes font foi, pas le nom : un
 * téléphone renomme volontiers un fichier (« days 2.csv », « days (1).csv »).
 */
export function identifyCsv(text: string): CsvName | null {
  const headers = new Set(csvHeaders(text))
  const has = (...names: string[]) => names.every((name) => headers.has(name))
  if (has('day_id', 'name')) return 'activities.csv'
  if (has('day_id', 'type')) return 'transports.csv'
  if (has('id', 'date', 'city')) return 'days.csv'
  return null
}

/** Lit un export JSON : `{ title?, itinerary: [...] }`, comme `exportData` le produit. */
export function parseItineraryJson(text: string): {
  itinerary: DayItinerary[]
  title?: string
} {
  const parsed = JSON.parse(text) as {
    itinerary?: unknown
    title?: unknown
  } | null
  if (!parsed || !Array.isArray(parsed.itinerary)) {
    throw new Error('Format invalide : tableau itinerary manquant')
  }
  if (parsed.itinerary.length === 0) {
    throw new Error('Le fichier ne contient aucune journée.')
  }
  return {
    itinerary: parsed.itinerary as DayItinerary[],
    title:
      typeof parsed.title === 'string' && parsed.title.trim()
        ? parsed.title.trim()
        : undefined,
  }
}

export interface ParsedFiles {
  itinerary: DayItinerary[]
  title?: string
  source: Extract<TripSource, FileFormat>
}

export type Recognition =
  /** Un voyage complet au format TripBrain, prêt pour l'aperçu. */
  | { kind: 'trip'; trip: ParsedFiles; fileName?: string }
  /** Une partie des CSV d'un voyage : il en manque. */
  | { kind: 'csv-incomplete'; parts: CsvParts }
  /** Un fichier d'une autre forme : un programme à recopier, ou rien. */
  | { kind: 'other'; file: File }

async function recognizeCsv(
  files: File[],
  parts: CsvParts,
): Promise<Recognition> {
  const picked: CsvParts = {}
  for (const file of files) {
    const text = await file.text()
    const name = identifyCsv(text)
    if (!name) {
      if (files.length === 1 && Object.keys(parts).length === 0) {
        return { kind: 'other', file }
      }
      throw new Error(
        `« ${file.name} » n’est pas reconnu : ses colonnes ne sont pas au format TripBrain.`,
      )
    }
    if (picked[name]) {
      throw new Error(
        `Deux des fichiers choisis sont des « ${name} ». Gardez-en un seul.`,
      )
    }
    // Recopié en mémoire : le fichier d'origine peut ne plus être lisible
    // quand le dernier des trois arrive.
    picked[name] = new File([text], name, { type: 'text/csv' })
  }

  const all: CsvParts = { ...parts, ...picked }
  if (csvChecklist(all).some((item) => !item.found)) {
    return { kind: 'csv-incomplete', parts: all }
  }
  const { importFromCsv } = await import('@/lib/importItinerary')
  const { itinerary } = await importFromCsv(Object.values(all))
  if (itinerary.length === 0) {
    throw new Error('Le fichier days.csv ne contient aucune journée.')
  }
  return { kind: 'trip', trip: { itinerary, source: 'csv' } }
}

/**
 * Que sont ces fichiers ? `parts` porte les CSV déjà reçus : les trois
 * s'apportent ensemble ou l'un après l'autre. Lève une erreur au message
 * affichable quand un fichier TripBrain est abîmé ou vide.
 */
export async function recognizeFiles(
  files: File[],
  parts: CsvParts = {},
): Promise<Recognition> {
  if (files.length === 0) throw new Error('Aucun fichier sélectionné.')
  if (files.every((file) => extensionOf(file.name) === 'csv')) {
    return recognizeCsv(files, parts)
  }
  if (files.length > 1) {
    throw new Error(
      'Choisissez un seul fichier à la fois. Seuls les CSV d’un voyage se choisissent ensemble.',
    )
  }

  const [file] = files
  const extension = extensionOf(file.name)
  if (extension === 'json') {
    const text = await file.text()
    let parsed: unknown
    try {
      parsed = JSON.parse(text)
    } catch {
      throw new SyntaxError(
        'Ce fichier JSON est illisible : vérifiez qu’il est complet.',
      )
    }
    if (!parsed || typeof parsed !== 'object' || !('itinerary' in parsed)) {
      return { kind: 'other', file }
    }
    return {
      kind: 'trip',
      trip: { ...parseItineraryJson(text), source: 'json' },
      fileName: file.name,
    }
  }
  if (extension === 'xlsx') {
    const { importFromXlsx } = await import('@/lib/importItinerary')
    let itinerary: DayItinerary[]
    try {
      itinerary = (await importFromXlsx(file)).itinerary
    } catch (error) {
      if (!(error instanceof MissingSheetError)) {
        throw new Error('Ce fichier Excel est illisible ou abîmé.')
      }
      if (error.foreign) return { kind: 'other', file }
      throw error
    }
    if (itinerary.length === 0) {
      throw new Error('Le fichier ne contient aucune journée.')
    }
    return {
      kind: 'trip',
      trip: { itinerary, source: 'xlsx' },
      fileName: file.name,
    }
  }
  return { kind: 'other', file }
}
