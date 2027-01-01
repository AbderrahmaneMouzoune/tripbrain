import { CheckCircle2, CircleDashed } from 'lucide-react'
import { cn } from '@/lib/utils'
import {
  csvChecklist,
  type CsvParts,
} from '@/components/onboarding/import-files'

/** Les CSV d'un voyage déjà reçus, et ceux qui restent à choisir. */
export function CsvChecklist({
  parts,
  onReset,
}: {
  parts: CsvParts
  onReset: () => void
}) {
  const items = csvChecklist(parts)
  const missing = items.filter((item) => !item.found)
  return (
    <div
      role="status"
      className="bg-primary-soft border-primary/30 flex flex-col gap-2.5 rounded-[18px] border p-3.5"
    >
      <p className="text-primary-strong text-sm leading-snug font-extrabold">
        {missing.length > 1
          ? `Encore ${missing.length} fichiers, ensemble ou l’un après l’autre.`
          : 'Encore 1 fichier et votre voyage est complet.'}
      </p>
      <ul
        aria-label="Fichiers reçus"
        className="bg-card flex flex-col gap-0.5 rounded-xl px-2.5 py-2"
      >
        {items.map((item) => (
          <li key={item.name} className="flex min-h-7 items-center gap-2">
            {item.found ? (
              <CheckCircle2
                className="text-success size-4 shrink-0"
                aria-hidden
              />
            ) : (
              <CircleDashed
                className="text-muted-foreground size-4 shrink-0"
                aria-hidden
              />
            )}
            <span
              className={cn(
                'flex-1 font-mono text-[13px] font-medium',
                !item.found && 'text-muted-foreground',
              )}
            >
              {item.name}
            </span>
            <span
              className={cn(
                'text-xs font-extrabold',
                item.found ? 'text-success' : 'text-muted-foreground',
              )}
            >
              {item.found ? 'Reçu' : 'À choisir'}
            </span>
          </li>
        ))}
      </ul>
      <button
        type="button"
        onClick={onReset}
        className="text-primary min-h-11 self-start text-[13px] font-extrabold"
      >
        Recommencer
      </button>
    </div>
  )
}
