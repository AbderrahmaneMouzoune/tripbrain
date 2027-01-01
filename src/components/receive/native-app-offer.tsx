'use client'

import { Download } from 'lucide-react'
import { AppIcon } from '@/components/app-icon'
import { Button } from '@/components/ui/button'
import { usePwaInstall } from '@/components/pwa-install-provider'
import { trackEvent } from '@/lib/analytics/client'
import { getNativeAppShareUrl, type IncomingShare } from '@/lib/share'
import { STORE_URLS } from '@/lib/site-links'

/**
 * Partage ouvert dans le navigateur d'un iPhone : proposer l'app, puis y
 * emmener le voyage. L'enregistrement dans le navigateur reste possible.
 *
 * iPhone seulement : l'app n'est pas encore publiée sur le Play Store.
 */
export function NativeAppOffer({ incoming }: { incoming: IncomingShare }) {
  const { platform, isStandalone } = usePwaInstall()
  const ios = platform === 'ios-safari' || platform === 'ios-browser'
  if (!ios || isStandalone) return null

  return (
    <section
      aria-label="Application TripBrain"
      className="bg-card border-primary mb-4 flex flex-col gap-3 rounded-[22px] border-2 p-4"
    >
      <div className="flex items-center gap-3">
        <AppIcon size="sm" />
        <div className="min-w-0 flex-1">
          <h2 className="text-base leading-tight font-extrabold">
            Ce voyage est mieux dans l’app
          </h2>
          <p className="text-muted-foreground mt-0.5 text-[13px] leading-snug">
            Après l’installation, revenez ici pour l’y ouvrir.
          </p>
        </div>
      </div>
      <Button asChild size="lg2" className="w-full">
        <a
          href={STORE_URLS.ios}
          onClick={() =>
            trackEvent('native_app_link_opened', { target: 'store' })
          }
        >
          <Download aria-hidden />
          Télécharger l’app
        </a>
      </Button>
      <Button asChild variant="outline" size="lg2" className="w-full">
        <a
          href={getNativeAppShareUrl(incoming)}
          onClick={() =>
            trackEvent('native_app_link_opened', { target: 'app' })
          }
        >
          J’ai déjà l’app : ouvrir le voyage
        </a>
      </Button>
    </section>
  )
}
