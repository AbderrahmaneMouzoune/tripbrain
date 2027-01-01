'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { trackEvent } from '@/lib/analytics/client'
import { getNativeApp, isInsideNativeApp, isNativeApp } from '@/lib/native-app'

export type LocateOutcome = 'granted' | 'denied' | 'unavailable' | 'unsupported'

/**
 * Dernière position connue, gardée le temps de la session et jamais écrite :
 * la carte et les fiches la partagent sans reposer la question.
 */
let lastPosition: [number, number] | null = null

function requestPosition(): Promise<LocateOutcome> {
  if (!('geolocation' in navigator)) return Promise.resolve('unsupported')
  return new Promise((resolve) => {
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        lastPosition = [coords.latitude, coords.longitude]
        resolve('granted')
      },
      (error) =>
        resolve(
          error.code === error.PERMISSION_DENIED ? 'denied' : 'unavailable',
        ),
      { enableHighAccuracy: true, timeout: 10_000, maximumAge: 60_000 },
    )
  })
}

/** L'accès est-il déjà accordé ? Sans certitude, non : on ne surprend pas. */
async function isAlreadyGranted(): Promise<boolean> {
  if (lastPosition) return true
  try {
    const status = await navigator.permissions.query({ name: 'geolocation' })
    return status.state === 'granted'
  } catch {
    return false
  }
}

/** Ce qu'on dit quand la position manque, et si les réglages peuvent aider. */
export function locationProblem(outcome: Exclude<LocateOutcome, 'granted'>): {
  text: string
  settings: boolean
} {
  if (outcome === 'unsupported') {
    return { text: 'Position indisponible sur cet appareil', settings: false }
  }
  if (outcome === 'unavailable') {
    return { text: 'Position introuvable pour le moment', settings: false }
  }
  if (!isInsideNativeApp()) {
    return {
      text: 'Accès à la position refusé dans le navigateur',
      settings: false,
    }
  }
  // Dans l'app, l'autorisation se rend dans les réglages du téléphone.
  return {
    text:
      getNativeApp()?.platform === 'ios'
        ? 'Autorisez la localisation dans Réglages → TripBrain'
        : 'Autorisez la localisation dans les réglages de TripBrain',
    settings: isNativeApp(),
  }
}

/**
 * Position de l'utilisateur. `locate` la demande (sur un geste) ; `auto` la
 * rafraîchit en silence à l'ouverture, seulement si l'accès est déjà accordé.
 */
export function useUserPosition(
  surface: 'map' | 'activity',
  { auto = false }: { auto?: boolean } = {},
) {
  const [position, setPosition] = useState(lastPosition)
  const [locating, setLocating] = useState(false)
  const mounted = useRef(false)

  useEffect(() => {
    mounted.current = true
    if (auto) {
      void isAlreadyGranted().then(async (granted) => {
        if (!granted || !mounted.current) return
        await requestPosition()
        if (mounted.current) setPosition(lastPosition)
      })
    }
    return () => {
      mounted.current = false
    }
  }, [auto])

  const locate = useCallback(async (): Promise<LocateOutcome> => {
    setLocating(true)
    const outcome = await requestPosition()
    trackEvent('location_requested', {
      outcome: outcome === 'unsupported' ? 'unavailable' : outcome,
      surface,
    })
    if (mounted.current) {
      setLocating(false)
      if (outcome === 'granted') setPosition(lastPosition)
    }
    return outcome
  }, [surface])

  return { position, locating, locate }
}
