'use client'

import { useRef, useState, type DragEvent } from 'react'
import Link from 'next/link'
import {
  AlertCircle,
  ArrowRight,
  Braces,
  Download,
  FileSpreadsheet,
  Table,
  Upload,
} from 'lucide-react'
import { MobileScreen } from '@/components/mobile/mobile-screen'
import { IconBadge, type BadgeTone } from '@/components/mobile/icon-badge'
import { SectionTitle } from '@/components/mobile/section-title'
import { Button } from '@/components/ui/button'
import type { ScreenProps } from '@/components/app/screen-props'
import { useAppNav } from '@/components/app/navigation'
import { useIsNativeApp } from '@/hooks/use-native-app'
import { trackEvent } from '@/lib/analytics/client'
import { importFailureReason } from '@/lib/analytics/metrics'
import { cn } from '@/lib/utils'
import { TripPreviewStep } from '@/components/receive/trip-preview-step'
import {
  receivedFromFile,
  type ReceivedTrip,
} from '@/components/receive/received-trip'
import { CsvChecklist } from '@/components/onboarding/csv-checklist'
import { programFileKind } from '@/lib/generator/program-file'
import {
  ITINERARY_FILE_ACCEPT,
  formatOf,
  recognizeFiles,
  type CsvParts,
  type FileFormat,
} from '@/components/onboarding/import-files'

const FORMATS: {
  format: FileFormat
  icon: typeof Braces
  tone: BadgeTone
  name: string
  extension: string
  description: string
}[] = [
  {
    format: 'json',
    icon: Braces,
    tone: 'primary',
    name: 'JSON',
    extension: '.json',
    description: 'Export TripBrain ou générateur',
  },
  {
    format: 'xlsx',
    icon: FileSpreadsheet,
    tone: 'success',
    name: 'Excel',
    extension: '.xlsx',
    description: '3 onglets : jours, activités, trajets',
  },
  {
    format: 'csv',
    icon: Table,
    tone: 'accent',
    name: 'CSV',
    extension: '3 × .csv',
    description: 'Jours, activités et trajets : ensemble ou l’un après l’autre',
  },
]

interface ImportError {
  message: string
  format?: FileFormat
  /** Lisible, mais pas au format TripBrain : à faire recopier. */
  program?: boolean
}

/**
 * Choix et lecture d'un fichier d'itinéraire. Rien n'est enregistré ici : le
 * voyage lu part vers l'aperçu (`onParsed`), qui décide.
 */
export function ImportFilePanel({
  onBack,
  progress,
  onParsed,
}: {
  onBack: () => void
  progress?: { step: number; total: number }
  onParsed: (received: ReceivedTrip) => void
}) {
  const native = useIsNativeApp()
  const { push } = useAppNav()
  const inputRef = useRef<HTMLInputElement>(null)
  const [error, setError] = useState<ImportError | null>(null)
  const [parts, setParts] = useState<CsvParts>({})
  const [reading, setReading] = useState(false)
  const [dragging, setDragging] = useState(false)
  const [templateState, setTemplateState] = useState<
    'idle' | 'loading' | 'error'
  >('idle')

  const handleFiles = async (files: File[]) => {
    if (files.length === 0) return
    setError(null)
    setReading(true)
    try {
      const result = await recognizeFiles(files, parts)
      if (result.kind === 'csv-incomplete') {
        setParts(result.parts)
      } else if (result.kind === 'trip') {
        setParts({})
        onParsed(receivedFromFile(result.trip, result.fileName))
      } else {
        const program = programFileKind(result.file.name) !== null
        setError({
          message: program
            ? 'Ce fichier n’est pas au format TripBrain, mais on peut recopier son programme pour vous.'
            : 'Format non pris en charge. Choisissez un fichier JSON, Excel ou CSV.',
          program,
        })
      }
    } catch (err) {
      const format = formatOf(files)
      // Seule la nature de l'échec est mesurée : ni le fichier, ni son nom.
      if (format) {
        trackEvent('trip_import_failed', {
          source: format,
          reason: importFailureReason(err),
        })
      }
      setError({
        message:
          err instanceof Error ? err.message : 'Erreur lors de l’import.',
        format: format ?? undefined,
      })
    } finally {
      setReading(false)
    }
  }

  const incomplete = Object.keys(parts).length > 0

  const handleDrop = (event: DragEvent) => {
    event.preventDefault()
    setDragging(false)
    void handleFiles(Array.from(event.dataTransfer.files))
  }

  const handleTemplate = async () => {
    setTemplateState('loading')
    try {
      const { downloadXlsxTemplate } =
        await import('@/components/import-format-guide')
      await downloadXlsxTemplate()
      setTemplateState('idle')
    } catch {
      setTemplateState('error')
    }
  }

  return (
    <MobileScreen
      onBack={onBack}
      progress={progress}
      title="Importer un fichier"
      description="Trois formats sont acceptés."
      footer={
        <>
          <Button
            size="xl"
            className="w-full"
            disabled={reading}
            onClick={() => {
              setError(null)
              inputRef.current?.click()
            }}
          >
            <Upload aria-hidden />
            {reading
              ? 'Lecture du fichier…'
              : incomplete
                ? 'Choisir la suite'
                : 'Choisir un fichier'}
          </Button>
          <Button
            variant="outline"
            size="lg2"
            className="w-full"
            disabled={templateState === 'loading'}
            onClick={handleTemplate}
          >
            <Download aria-hidden />
            {templateState === 'loading'
              ? 'Préparation du modèle…'
              : native
                ? 'Enregistrer un modèle Excel'
                : 'Télécharger un modèle Excel'}
          </Button>
          {templateState === 'error' && (
            <p role="alert" className="text-destructive text-center text-xs">
              Le modèle n’a pas pu être généré. Réessayez.
            </p>
          )}
        </>
      }
    >
      {error && (
        <div
          role="alert"
          className="bg-destructive-soft border-destructive/30 mb-3 flex flex-col gap-2.5 rounded-[18px] border p-3.5"
        >
          <div className="flex items-start gap-2.5">
            <span className="bg-card text-destructive flex size-8 shrink-0 items-center justify-center rounded-[10px]">
              <AlertCircle className="size-[18px]" aria-hidden />
            </span>
            <p className="text-destructive flex-1 text-sm leading-snug font-extrabold">
              {error.message}
            </p>
          </div>
          {error.program && (
            <Button
              variant="outline"
              className="w-full"
              onClick={() => push({ kind: 'import-program' })}
            >
              Faire recopier mon programme
            </Button>
          )}
        </div>
      )}

      {incomplete && (
        <div className="mb-3">
          <CsvChecklist parts={parts} onReset={() => setParts({})} />
        </div>
      )}

      <SectionTitle
        className="mb-1 px-0"
        action={
          <Link
            href="/guide"
            className="text-primary inline-flex min-h-11 items-center gap-1 text-sm font-extrabold"
          >
            Guide d’import complet
            <ArrowRight className="size-4" aria-hidden />
          </Link>
        }
      >
        <span className="text-secondary-strong">Formats acceptés</span>
      </SectionTitle>

      <ul
        onDrop={handleDrop}
        onDragOver={(event) => {
          event.preventDefault()
          setDragging(true)
        }}
        onDragLeave={() => setDragging(false)}
        className={cn(
          'flex flex-col gap-2 rounded-[22px] transition-shadow',
          dragging && 'ring-primary/40 ring-4',
        )}
      >
        {FORMATS.map((item) => (
          <li
            key={item.format}
            className={cn(
              'bg-card flex items-center gap-3 rounded-[20px] px-3.5 py-3',
              error?.format === item.format
                ? 'border-destructive/40 border-2'
                : 'border-border border',
            )}
          >
            <IconBadge
              icon={item.icon}
              tone={item.tone}
              className="size-11 rounded-[14px]"
            />
            <span className="flex min-w-0 flex-1 flex-col gap-0.5">
              <span className="flex items-center gap-2">
                <span className="text-base font-extrabold">{item.name}</span>
                <span className="text-muted-foreground font-mono text-xs font-medium">
                  {item.extension}
                </span>
              </span>
              <span className="text-muted-foreground text-[13px] leading-snug">
                {item.description}
              </span>
            </span>
          </li>
        ))}
      </ul>

      <input
        ref={inputRef}
        type="file"
        accept={ITINERARY_FILE_ACCEPT}
        multiple
        className="sr-only"
        tabIndex={-1}
        aria-hidden
        onChange={(event) => {
          void handleFiles(Array.from(event.target.files ?? []))
          // Le même fichier reste sélectionnable après une erreur.
          event.target.value = ''
        }}
      />
    </MobileScreen>
  )
}

/**
 * Import d'un fichier depuis le menu (voyage déjà ouvert) : choix du fichier,
 * aperçu avec ajouter / remplacer, puis l'écran « voyage prêt ».
 */
export function ImportFileScreen({ onClose }: ScreenProps<'import-file'>) {
  const { replace } = useAppNav()
  const [received, setReceived] = useState<ReceivedTrip | null>(null)

  if (received) {
    return (
      <TripPreviewStep
        received={received}
        onBack={() => setReceived(null)}
        onSaved={() => replace({ kind: 'trip-ready' })}
      />
    )
  }
  return <ImportFilePanel onBack={onClose} onParsed={setReceived} />
}
