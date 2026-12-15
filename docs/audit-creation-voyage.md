# Audit — créer ou importer un voyage

_Décembre 2026. Périmètre : tout ce qui se passe entre « je n'ai pas encore ce voyage dans
l'app » et « il est enregistré ». Le roadbook lui-même (Aujourd'hui, Programme, documents) est
hors périmètre : il donne satisfaction._

## 1. Le constat de départ

Retour du propriétaire, après le voyage en Pologne :

- **On ne sait pas quel bouton choisir.** Code, QR, programme, générateur, fichier TripBrain : le
  point de départ n'est pas évident.
- **On a l'impression que ce sera impossible à modifier** une fois enregistré.
- **On voudrait valider le voyage avant**, ou **le faire valider par d'autres** (les compagnons)
  avant de s'engager.
- Ce qui a marché pour la Pologne : **préparer le voyage avec une IA (ChatGPT ou Claude), lui
  donner le format du guide d'import, puis importer le fichier**. Le parcours « J'ai déjà un
  programme ailleurs » (texte ou PDF recopié par l'IA) marche bien lui aussi.

Pas de données d'usage pour confirmer ou nuancer : le projet PostHog de TripBrain ne reçoit
aucun des événements du parcours (`onboarding_viewed`, `generator_opened`, `trip_imported`…), seulement des
pages vues. Voir §6, recommandation R0.

## 2. Ce qui existe aujourd'hui

### Les portes d'entrée

| Où | Ce qu'on voit | Fichier |
| --- | --- | --- |
| Premier lancement | 4 cartes + « J'ai un fichier au format TripBrain » + « Quel format utiliser ? » | `onboarding/onboarding-flow.tsx`, `onboarding/intention-options.tsx` |
| Liste des voyages → Nouveau voyage | Les 4 mêmes cartes, **sans** l'entrée « fichier TripBrain » | `trip-menu/new-trip-sheet.tsx` |
| Menu → Créer | 3 lignes aux libellés différents : « Créer un autre itinéraire », « Importer un programme existant », « Importer un fichier TripBrain » | `trip-menu/menu-screen.tsx` |
| Mode démo | Encore une variante | `onboarding/demo-chrome.tsx` |
| Site tripbrain.fr | Générateur et page « Importer un programme » séparés, retour dans l'app par un code | dépôt `tripbrain-landing` |

Les 4 cartes, dans l'ordre :

1. « Je l'ai préparé sur tripbrain.fr » (badge « Le plus fréquent »)
2. « On me l'a partagé »
3. « J'ai déjà un programme ailleurs »
4. « Je n'ai pas encore de programme »

### Les trois moteurs derrière

| Moteur | Entrée | IA côté serveur | Écran de relecture |
| --- | --- | --- | --- |
| Générateur | 21 questions, une par écran (`lib/generator/trip-journey.ts`) | oui | `GenerationResult` : Affiner / Enregistrer |
| Import de programme | texte collé ou fichier (PDF, Word, Excel, CSV, texte) | oui | `GenerationResult` : Corriger / Enregistrer |
| Fichier TripBrain | JSON, Excel ou CSV au format du guide | non, lecture locale | `TripPreviewStep` : Enregistrer / « Ce n'est pas le bon voyage » |

## 3. Problème n°1 — le choix du point de départ

**Ce qui se passe.** L'écran demande « Où en est votre voyage ? » et répond par des _canaux_
(un site, un partage, un fichier, un générateur). Or le voyageur ne pense pas en canaux, il
pense : _« j'ai quelque chose »_ ou _« je n'ai rien »_.

Constats précis :

- **Deux portes pour la même chose.** « J'ai déjà un programme ailleurs » et « J'ai un fichier au
  format TripBrain » font la même promesse (« j'apporte mon voyage ») avec deux moteurs
  différents. Celui qui a un JSON fait par ChatGPT ne sait pas laquelle prendre. L'écran
  d'import de programme renvoie d'ailleurs vers l'autre (« Fichier déjà au format TripBrain ? »).
- **« Quel format utiliser ? » mène à un guide technique** (colonnes, types, identifiants
  `day-1`) : c'est le parcours qui a marché pour la Pologne, mais il est présenté comme une note
  de bas de page pour initiés.
- **La carte mise en avant n'est pas la plus fréquente pour le propriétaire.** « Le plus
  fréquent » est affiché en dur sur le code tripbrain.fr, sans donnée pour l'appuyer.
- **Libellés incohérents** entre l'accueil, la feuille « Nouveau voyage » et le menu (§2) : on
  ne reconnaît pas d'un écran à l'autre qu'il s'agit des mêmes chemins.
- **La feuille « Nouveau voyage » oublie le fichier TripBrain**, présent à l'accueil et dans le
  menu.

## 4. Problème n°2 — « ce sera impossible à modifier »

**L'impression est en partie fondée.** Ce qu'on peut faire après l'enregistrement
(mode édition, `components/edit/`, `day/use-day-editor.tsx`) :

| Action | Possible après enregistrement ? |
| --- | --- |
| Modifier une activité, un transport, un hébergement (champs) | oui |
| Ajouter ou supprimer une activité dans une journée | oui |
| Ajouter, supprimer ou déplacer une **journée** | **non** (rien dans le code) |
| Décaler tout le voyage de quelques jours | **non** |
| Demander une correction à l'IA (« ajoute une journée à Gdańsk ») | **non** : « Affiner / Corriger » n'existe qu'avant l'enregistrement |
| Réimporter une version corrigée par-dessus | oui, via « Remplacer … » dans l'aperçu d'un fichier reçu, mais rien ne le dit |

Et rien ne le dit au moment décisif : l'écran de relecture propose « Enregistrer le voyage »
sans préciser ce qui restera modifiable. Le mot « Enregistrer », seul, sonne définitif.

## 5. Problème n°3 — valider avant, et faire valider par d'autres

- **Valider soi-même avant** : existe (écran de relecture, carte du trajet, points à vérifier),
  mais il n'est accessible qu'au bout du générateur ou de l'import, et se perd si l'on ferme.
- **Faire valider par d'autres** : **impossible avant l'enregistrement**. Le partage (code,
  QR, voyage synchronisé à plusieurs) ne s'applique qu'à un voyage enregistré. Il n'existe pas
  d'état « en préparation » ni de façon de recueillir un avis.

Comme tout reste sur le téléphone, enregistrer n'engage pourtant à rien. Le blocage tient
surtout aux mots et à l'absence d'un statut « brouillon ».

## 6. Recommandations

Classées par rapport effet / effort. Chacune peut faire l'objet d'une PR séparée.

| # | Recommandation | Effet | Effort |
| --- | --- | --- | --- |
| R0 | Vérifier pourquoi aucun événement du parcours n'arrive dans PostHog (consentement ? clé ? projet ?) | mesurer la suite | S |
| R1 | **Deux portes au lieu de cinq** : « J'ai déjà quelque chose » (code, lien, QR, texte, PDF, fichier, JSON : l'app détecte quoi) / « Je pars de zéro » | problème n°1 | M |
| R2 | **Une seule entrée « Apporter mon programme »** : si le fichier est déjà au format TripBrain, lecture locale directe ; sinon, IA. Le voyageur n'a plus à savoir quel format il a | problème n°1 | S |
| R3 | **Rendre officiel le parcours Pologne** : bouton « Préparer avec ChatGPT ou Claude » qui copie une demande prête à coller (avec le format), puis « Coller la réponse » qui importe sans tableur ni guide | problème n°1, parcours qui a marché | S |
| R4 | **Le dire au moment d'enregistrer** : sous le bouton, « Tout reste modifiable ensuite : activités, horaires, adresses. » et renommer en « Ajouter à mes voyages » | problème n°2 | XS |
| R5 | **Ajouter / supprimer / déplacer une journée**, et décaler tout le voyage | problème n°2 | M |
| R6 | **Garder « Corriger avec l'IA » après l'enregistrement** (même feuille que « Affiner ») | problème n°2 | M |
| R7 | **Statut « En préparation »** : le voyage s'enregistre tout de suite comme brouillon, s'affiche comme tel, et devient « prêt » quand on le valide | problèmes n°2 et 3 | M |
| R8 | **Partager un brouillon pour avis** : lien ou code qui ouvre l'aperçu chez un compagnon, avec un retour simple (👍 / commentaire par journée) | problème n°3 | L |
| R9 | Aligner les libellés de l'accueil, de « Nouveau voyage », du menu et du mode démo sur ceux de R1 | problème n°1 | XS |
| R10 | Générateur : 3 questions obligatoires (où, quand, qui) + une phrase libre ; les 18 autres en « Préciser » facultatif | moins d'abandon | M |

### Ordre conseillé

1. **Lot rapide (une PR)** : R4 + R9 + R2. Aucune nouvelle notion, que des mots et un
   aiguillage.
2. **Lot « mon IA »** : R3. C'est ce qui a marché pour la Pologne, en deux taps.
3. **Lot « rien n'est définitif »** : R5 + R6 + R7.
4. **Plus tard** : R8 (demande un aller-retour entre téléphones), R10 (seulement si les données
   de R0 montrent que le générateur est utilisé).

### Maquette de R1 (écran « Nouveau voyage »)

```
Nouveau voyage

┌─────────────────────────────────────────┐
│  J'ai déjà quelque chose                │
│  Un code, un lien, un PDF, un mail,     │
│  une réponse de ChatGPT, un fichier     │
│  [ Coller ]  [ Fichier ]  [ Scanner ]   │
└─────────────────────────────────────────┘
┌─────────────────────────────────────────┐
│  Je pars de zéro                        │
│  Préparez-le avec notre générateur      │
│  ou avec votre IA habituelle            │
└─────────────────────────────────────────┘

Tout reste modifiable ensuite.
```

« Coller » lit le presse-papiers et reconnaît seul un code TripBrain, un lien de partage, un
JSON TripBrain ou un texte libre (envoyé à l'IA). C'est la logique de
`onboarding/use-clipboard-share.ts`, étendue.

## 7. Décisions ouvertes

1. R1 : faut-il garder « Je l'ai préparé sur tripbrain.fr » comme carte à part, ou le fondre dans
   « J'ai déjà quelque chose » ?
2. R3 : la demande copiée doit-elle viser le JSON (fidèle, sans IA côté TripBrain, gratuit) ou un
   texte libre relu par l'import de programme (plus tolérant, coûte un appel IA) ?
3. R7 : un voyage « En préparation » doit-il déjà déclencher les rappels (veille de vol, programme
   du matin), ou seulement une fois validé ?
4. R8 : l'avis des compagnons passe-t-il par le serveur de partage existant (`@s3nd/core`), ce qui
   veut dire que le brouillon quitte le téléphone ?
