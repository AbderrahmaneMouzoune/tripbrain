/**
 * « C'est quoi ? » : poser la question d'une activité à un assistant IA.
 *
 * TripBrain n'appelle aucun modèle ici : il prépare une question et ouvre le
 * service choisi, avec le compte du voyageur. Seuls le nom de l'activité et la
 * ville y figurent. Adresse, dates, notes et réservations n'en sortent pas.
 */

import type { Activity } from './itinerary-data'

export type AiAssistantId = 'chatgpt' | 'claude' | 'gemini'

export interface AiAssistant {
  id: AiAssistantId
  name: string
  /** Le service remplit-il la question depuis le lien ? Sinon, on la colle. */
  prefills: boolean
  buildUrl: (question: string) => string
}

/**
 * `?q=` n'est documenté ni par ChatGPT ni par Claude sur le web, et Gemini n'a
 * pas d'équivalent : la question est donc toujours copiée en plus.
 */
export const AI_ASSISTANTS: readonly AiAssistant[] = [
  {
    id: 'chatgpt',
    name: 'ChatGPT',
    prefills: true,
    buildUrl: (question) =>
      `https://chatgpt.com/?q=${encodeURIComponent(question)}`,
  },
  {
    id: 'claude',
    name: 'Claude',
    prefills: true,
    buildUrl: (question) =>
      `https://claude.ai/new?q=${encodeURIComponent(question)}`,
  },
  {
    id: 'gemini',
    name: 'Gemini',
    prefills: false,
    buildUrl: () => 'https://gemini.google.com/app',
  },
]

/** La question posée, ou `null` tant que l'activité n'a pas de nom. */
export function activityQuestion(
  activity: Pick<Activity, 'name'>,
  city: string | undefined,
): string | null {
  const name = activity.name?.trim()
  if (!name) return null
  const place = city?.trim()
  const where = place ? ` (étape de mon voyage à ${place})` : ''
  return `C’est quoi « ${name} »${where} ? Explique-moi en quelques phrases ce que c’est, pourquoi ça vaut le coup et ce qu’il faut savoir avant d’y aller.`
}
