'use client'

import { useState } from 'react'
import { ExternalLink, MessageCircleQuestion } from 'lucide-react'
import type { Activity } from '@/lib/itinerary-data'
import { activityQuestion, AI_ASSISTANTS } from '@/lib/ai-assistants'
import { trackEvent } from '@/lib/analytics/client'
import { cn } from '@/lib/utils'
import { BottomSheet } from '@/components/mobile/bottom-sheet'

/**
 * Bouton « C'est quoi ? » d'une activité : une feuille montre la question,
 * puis l'ouvre dans ChatGPT, Claude ou Gemini. Rien ne part avant ce choix.
 */
export function AskAiButton({
  activity,
  city,
  surface,
  onCopy,
  className,
}: {
  activity: Activity
  city: string | undefined
  surface: 'day' | 'activity'
  /** Copie avec retour visible (`editor.copyText`). */
  onCopy: (text: string, confirmation: string) => Promise<void>
  className?: string
}) {
  const [open, setOpen] = useState(false)
  const question = activityQuestion(activity, city)
  if (!question) return null

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={`Demander à une IA ce que c’est : ${activity.name}`}
        className={cn(
          'text-primary pressable focus-visible:ring-ring/50 flex size-11 shrink-0 items-center justify-center rounded-full outline-none focus-visible:ring-[3px]',
          className,
        )}
      >
        <MessageCircleQuestion className="size-[22px]" aria-hidden />
      </button>

      <BottomSheet
        open={open}
        onOpenChange={setOpen}
        title="C’est quoi ?"
        description="Posez la question à l’IA de votre choix. Elle s’ouvre hors de TripBrain."
      >
        <p className="bg-muted rounded-2xl px-3.5 py-3 text-sm leading-5 select-text">
          {question}
        </p>
        <ul className="divide-border/70 mt-2 divide-y">
          {AI_ASSISTANTS.map((assistant) => (
            <li key={assistant.id}>
              <a
                href={assistant.buildUrl(question)}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => {
                  trackEvent('ai_question_opened', {
                    assistant: assistant.id,
                    surface,
                  })
                  void onCopy(question, 'Question copiée')
                  setOpen(false)
                }}
                className="pressable focus-visible:ring-ring/50 flex min-h-14 items-center gap-3 rounded-xl py-2 outline-none focus-visible:ring-[3px]"
              >
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="text-base font-extrabold">
                    {assistant.name}
                  </span>
                  <span className="text-muted-foreground text-[13px]">
                    {assistant.prefills
                      ? 'Question déjà écrite, et copiée au cas où'
                      : 'Question copiée, à coller dans Gemini'}
                  </span>
                </span>
                <ExternalLink
                  className="text-muted-foreground size-[18px] shrink-0"
                  aria-hidden
                />
              </a>
            </li>
          ))}
        </ul>
      </BottomSheet>
    </>
  )
}
