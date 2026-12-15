# Décalages de mise en page (layout shifts)

Audit de décembre 2026 : chaque page chargée en 3G (400 ms de latence,
500 kbit/s), cache désactivé, service worker bloqué, en largeur mobile
(390 px) et desktop (1440 px). Puis les parcours principaux cliqués de bout en
bout, en relevant chaque décalage après chaque geste, pas seulement au
chargement.

## Ce qui a été parcouru

- **Chargements à froid** : `/`, `/?demo=true`, `/guide`, `/mentions-legales`,
  `/politique-de-confidentialite`, `/s/<code>`.
- **Voyage exemple** : photos du jour, « Conseils, bagages », « C'est fait »,
  changement de jour, fiche activité, fiche trajet, fiche hébergement, onglets
  Programme, Carte, Documents, menu « Voyage et réglages ».
- **Menu** : Mes voyages, Partager (lien, QR code, code à dicter, erreur
  serveur et « Réessayer »), Recevoir un partage (saisie du code, erreur),
  Calendrier, Générateur, Importer un programme, Importer un fichier,
  Disponible hors ligne.
- **Onboarding** : « Commencer » puis chacune des cinq entrées.

Les images avaient déjà toutes un conteneur aux dimensions fixées
(`aspect-[304/166]`, `h-[206px]`…) : aucune ne pousse le contenu en arrivant.
Les compteurs qui bougent (téléchargement hors ligne, `0/8` du code) étaient
déjà en `tabular-nums`, et les chiffres de Nunito sont tabulaires d'origine.

## Corrigé

Somme des décalages mesurée sur le même scénario, avant → après (mobile, 3G).

| Où                                                       | Avant | Après  | Cause                                                                                                                                                                                                                                              | Correctif                                                                                                                                                                                                                                                                                                                  |
| -------------------------------------------------------- | ----- | ------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/guide`, bandeau « Vous n'avez aucun fichier ? »        | 0,26  | 0,003  | Le bandeau démarrait caché et n'apparaissait qu'après l'hydratation (~8 s en 3G), en poussant tout le guide de 164 px vers le bas.                                                                                                                 | Rendu par le serveur, à sa place. Pour qui l'a déjà refermé, un script dans la page le masque **avant la première peinture** (attribut sur `<html>` + règle CSS), puis `useSyncExternalStore` le retire.                                                                                                                   |
| Onglet Carte, fiche du repère sélectionné                | 0,21  | 0,0002 | La sélection n'était connue qu'après un `useEffect` : la carte s'affichait sans fiche, puis la fiche surgissait une image plus tard et le bouton « ma position » sautait de 130 px. Même clignotement à chaque changement de jour depuis la carte. | Sélection par défaut (prochaine étape localisée) calculée pendant le rendu ; même chose pour l'étape de « Tout le voyage » L'entrée animée de la fiche (`animate-rise`, transform et opacité seulement) rejoue toujours à chaque jour : la fiche est remontée avec une clé par jour, sans laisser d'image vide entre deux. |
| Recevoir un partage, champ du code                       | 0,004 | 0      | Champ centré : chaque chiffre tapé faisait glisser les précédents d'un demi-caractère, et le premier ne tombait pas sur le premier « 0 » du modèle.                                                                                                | Texte aligné à gauche dans un bloc centré de la largeur exacte de « 0000 0000 » : chaque chiffre remplace son « 0 ».                                                                                                                                                                                                       |
| Générateur, puces d'idées et raccourcis de date et durée | 0,001 | 0      | La puce choisie gagnait une coche (14 px + 6 px) : elle s'élargissait et poussait ses voisines, parfois à la ligne, au moment où l'on visait la suivante.                                                                                          | La puce sans icône garde la place de la coche en marge, répartie des deux côtés : même largeur choisie ou non.                                                                                                                                                                                                             |

## Pas corrigé, à trancher

- **Arrivée des polices sur `/guide` (0,11 sur mobile).** Le texte du guide
  s'affiche avec la police de secours avant que Nunito arrive (~2,6 s en
  3G). La police de secours est déjà calibrée par `next/font`, mais il reste
  des retours à la ligne différents. Supprimer ce saut demande
  `display: 'optional'` : au premier chargement lent, la page garde alors la
  police de secours jusqu'au rechargement suivant, et cela vaut aussi pour
  l'application. L'application elle-même n'est pas concernée en pratique : elle
  affiche « Chargement… » jusqu'à ce que son JavaScript arrive, et les polices
  sont là bien avant.
- **« Prochaine étape » qui change avec l'heure.** À l'heure de fermeture d'un
  lieu, la carte « Prochaine étape » passe d'elle-même à l'activité suivante
  (`useNow`, toutes les minutes) : la liste se réorganise sans geste de
  l'utilisateur, au moment où il pouvait viser « C'est fait ». C'est un
  comportement voulu ; on pourrait différer ce changement jusqu'au prochain
  retour sur l'onglet.

## Jugé normal

Les décalages qui suivent immédiatement un geste et que ce geste demande
(dérouler « Conseils », cocher « C'est fait » qui déplace la mise en avant sur
l'étape suivante) ne sont pas des défauts. La mesure Web Vitals les exclut
d'ailleurs du CLS (moins de 500 ms après le geste).

## Rejouer l'audit

L'outil n'est pas dans le dépôt : un `PerformanceObserver` sur `layout-shift`
injecté avant le chargement de la page (Playwright, `addInitScript`), avec un
réseau ralenti par le protocole DevTools :

```js
const cdp = await context.newCDPSession(page)
await cdp.send('Network.enable')
await cdp.send('Network.setCacheDisabled', { cacheDisabled: true })
await cdp.send('Network.emulateNetworkConditions', {
  offline: false,
  latency: 400,
  downloadThroughput: (500 * 1024) / 8,
  uploadThroughput: (300 * 1024) / 8,
})
```

Deux pièges rencontrés :

- Une astuce contextuelle (voile modal) intercepte les clics, et Playwright
  fait alors défiler la page en boucle derrière elle, ce qui imite un bug
  d'oscillation. Désactiver les astuces avant le chargement :
  `localStorage['tripbrain-preferences'] = '{"tipsDismissed":true}'`.
- Un `next start` resté actif d'un build précédent sert des fragments qui ne
  correspondent plus : page blanche, « Failed to load chunk ». Arrêter
  `next-server` avant de relancer.
