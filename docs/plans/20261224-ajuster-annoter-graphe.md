# Ajuster les relevés et annoter sur le graphe : plan d'implémentation

Plan du 24 décembre 2026, écrit à partir de `main` (`712bd22`). Il couvre la version de
test qui suit la 3.1.14. La référence à jour, une fois le travail fusionné, sera
`docs/features/ajuster-annoter-graphe.md`.

## 1. Ce que la version apporte

Trois outils sur le graphe, les mêmes sur la page Graphe et dans l'Atelier :

- **Consulter** : le graphe tel qu'il est aujourd'hui (survol, déplacement, zoom).
- **Ajuster** : déplacer un changement d'état, un segment ou un événement ponctuel,
  changer l'observable d'un segment, en ajouter ou en supprimer. Chaque geste écrit
  dans les relevés, donc le graphe, les statistiques et les exports suivent.
- **Annoter** : poser des bulles avec flèche et des zones, les afficher ou les masquer.

Autour de ces outils :

- un **avertissement** à accepter une fois par chronique avant le premier ajustement ;
- un **historique** : annuler et rétablir action par action, tout annuler ;
- les **relevés d'origine** : gardés au premier ajustement, consultables (« Voir »), et
  rétablissables avec confirmation (« Rétablir ») ;
- les annotations **enregistrées dans la chronique** (`.jchronic`, sauvegarde
  automatique, cloud, duplication, fusion), **exportées** (PNG, JPEG, SVG, feuille Excel
  « Annotations ») et **affichées** sur le web et dans l'application mobile.

Hors de cette version : dessin à main levée, déplacement de Début, Fin et des pauses sur
le graphe, ajustement des catégories affichées en arrière-plan, création d'annotations
sur mobile, conversion dates ↔ durées d'une chronique qui a des relevés (la règle de
conversion des ancrages est écrite et testée, mais la conversion reste refusée).

## 2. Décisions

Décisions de Sylvain (24/12/2026) : outil nommé « Ajuster » ; gestes évidents au doigt
comme à la souris ; événements ponctuels déplaçables ; retour en arrière ; avertissement
à accepter ; en direct et en vidéo on ajuste l'original ; annotations pour toutes les
chroniques (traits, frises, arrière-plan), exportées, sans perte dans le fichier ;
bulle par défaut, infobulle en option ; catégorie supprimée : annotations gardées, non
affichées ; passage dates ↔ durées : annotations gardées, ancrages convertis ; « Voir »
et « Rétablir les relevés d'origine » ; aucune modification de la molette.

Retour de Sylvain après essai de la maquette (24/12, 15 h 31), qui prime sur le tableau
de gestes de la maquette :

1. On ne doit pas modifier par erreur en passant le doigt : il faut **prendre la main**
   sur une zone d'ajustement (appui maintenu, cercle qui se remplit), puis la bouger ;
   une fois lâchée, c'est **une action**.
2. Les zones d'ajustement **ne se superposent jamais**. Quand c'est trop dense, on ne
   peut pas ajuster : il faut zoomer, par geste ou sur le temps.
3. On annule les actions **une à une**, on peut les rétablir, et on peut **tout
   annuler**.

Choix de ce plan, à corriger si besoin (chacun tient en une constante ou une ligne) :

| Sujet | Choix | Pourquoi |
|---|---|---|
| Types « gardés » | Avertissement et relevés d'origine pour En direct, Chronomètre et Vidéo. Saisie manuelle et Parcours restent « libres » : pas d'avertissement, pas de copie. | Dans une saisie manuelle, tous les relevés sont déjà saisis à la main ; une copie prise au premier geste serait presque vide et « Rétablir » effacerait le travail. |
| Moment de la copie | Au premier ajustement réellement écrit, jamais remise à jour ensuite. | Accepter l'avertissement sans rien modifier ne doit rien figer. |
| Toucher un segment | Types gardés : petit menu (Remplacer par, À partir d'ici, Supprimer, Dates exactes). Types libres : l'éditeur actuel, comme aujourd'hui. | Ne pas ajouter un clic dans l'Atelier, validé tel quel. |
| Pendant un enregistrement | Ajuster est indisponible tant qu'une session d'enregistrement est ouverte. Annoter reste possible. | Le minuteur écrit dans les mêmes relevés. |
| Pincement à deux doigts | Inchangé (il zoome déjà sur la partie pincée). « Zoomer ici » règle le temps. | Aucun comportement validé ne change. |
| Tracé « Avant ajustement » | Interrupteur qui superpose les relevés d'origine en pointillé. Jamais dans les exports. | C'est la façon la plus directe de « voir » les relevés d'origine. |

## 3. Règles de fonctionnement

### 3.1 Outils et disponibilité

- L'outil courant est un état partagé par chronique ouverte (`view`, `adjust`,
  `annotate`), remis à sa valeur par défaut à chaque changement de chronique :
  `view` pour un type gardé, `adjust` pour un type libre.
- `usePlotEditingAvailability` renvoie un blocage parmi `'none'` (pas de relevé de
  début), `'locked'` (chronique en lecture seule), `'recording'` (session ouverte :
  `observation.isActive`), `'consent'` (type gardé, avertissement pas encore accepté),
  ou `null`. Le blocage `'live'` disparaît. Annoter n'est bloqué que par `'locked'`.
- La politique par type vient du registre (`@actograph/core`), jamais d'un test sur
  l'identifiant du type :

```ts
// packages/core/src/chronicle-types/registry.ts
readonly graphEditing: 'guarded' | 'free';

// packages/core/src/chronicle-types/resolve.ts
export interface GraphEditingPolicy {
  consent: boolean;        // avertissement à accepter
  keepOriginal: boolean;   // copie des relevés d'origine au premier ajustement
  tap: 'menu' | 'editor';  // ce qu'ouvre un toucher sur un segment
  defaultTool: 'view' | 'adjust';
}
export function resolveGraphEditingPolicy(observation: ChronicleObservationLike): GraphEditingPolicy;
```

### 3.2 Avertissement

Choisir « Ajuster » sur un type gardé sans acceptation ouvre un dialogue :

> **Ajuster sur le graphe modifie les relevés**
> Ce que vous déplacez, ajoutez ou supprimez ici est écrit dans les relevés de la
> chronique. Le graphe et les statistiques sont recalculés. Les relevés d'origine sont
> gardés : vous pouvez les revoir et les rétablir.

Boutons : « J'ai compris, ajuster », « Ajuster une copie » (duplique la chronique avec
le service existant, ouvre la copie, acceptation posée sur la copie), « Ne rien
changer ». L'acceptation est enregistrée dans `meta.readingsAdjustment =
{ v: 1, acceptedAt }`.

### 3.3 Gestes de l'outil Ajuster

Ce tableau suit la maquette refaite après l'essai de Sylvain, qu'il a validée le
24/12 à 15 h 48 avec un appui maintenu d'une seconde (entre 1 et 1,5 s). Les durées et
distances sont des constantes nommées (`packages/graph/src/interaction/types.ts`),
réglables sans toucher au reste.

**Cibles.** Une *poignée* par changement d'état (pilule sur le trait vertical du
changement, ou sur la limite entre deux blocs d'une frise), une par fin explicite, un
*cercle* par événement ponctuel. Un *segment* est le corps d'un état entre deux
changements.

**Prendre la main.**

- Au doigt et au stylet : appui maintenu sur une cible, sans bouger de plus de 12 px.
  Un grand cercle, qui dépasse du doigt, se remplit pendant une seconde. Plein : il
  passe au vert, l'appareil vibre s'il le permet, la cible est prise et suit le doigt
  sans délai ; le cercle vert suit le doigt jusqu'au relâchement. Un appui complet
  relâché sans déplacement ne change rien. Bouger avant la fin du cercle : c'est un déplacement du graphe, rien
  n'est modifié. Deux doigts : toujours zoom ou déplacement, et un second doigt pendant
  un glisser l'annule.
- À la souris : le survol met la cible en surbrillance et change le curseur ; appuyer
  sur une cible en surbrillance puis glisser (seuil de 4 px) la déplace. Pas d'attente :
  le survol montre déjà ce qui va être pris.
- Lâcher = une action, une entrée d'historique. Échap, ou revenir à la position de
  départ, annule le geste sans rien écrire.
- Un toucher court (sans glisser) n'écrit jamais rien : il ouvre un menu.

**Zones jamais superposées.** À chaque dessin et à chaque zoom, le moteur calcule les
zones de saisie à l'écran (22 px de chaque côté au doigt, 4,5 px à la souris). Deux
cibles dont les zones se toucheraient sont désactivées toutes les deux : dessinées en
gris, non saisissables. Un toucher sur l'une d'elles propose « Agrandir ici » (la
période affichée est divisée par quatre autour de ce point). Un segment ne se saisit
par son corps que si sa largeur libre dépasse 20 px au doigt, 8 px à la souris. Les
poignées reviennent d'elles-mêmes quand la période affichée les sépare. Un bandeau
donne le nombre de points désactivés : « 6 changements trop rapprochés : agrandissez
pour les ajuster. » Aucun nouveau geste de zoom : la molette et le pincement restent
ceux d'aujourd'hui.

**Gestes.**

| Geste (après prise en main pour les glisser) | Résultat | Relevés écrits |
|---|---|---|
| Glisser une poignée | Le changement se déplace, borné par ses voisins | 1 modifié |
| Glisser un segment à l'horizontale | Le segment se déplace en entier ; s'il n'a qu'un bout déplaçable, ce bout seul | 2 modifiés (ou 1) |
| Glisser un segment à la verticale (traits) | Il change de ligne, donc d'observable | 1 modifié ; les doublons créés avec les voisins sont supprimés |
| Glisser un événement ponctuel | Il se déplace | 1 modifié |
| Toucher un segment (type gardé) | Menu : « Remplacer par », « À partir d'ici, passer à », « Supprimer cet état », « Dates exactes… » | selon le choix |
| Toucher un segment (type libre) | L'éditeur actuel de l'écran | selon la saisie |
| Toucher une ligne ou un bandeau vide | Type gardé : menu « Ajouter ici ». Type libre : l'éditeur actuel en création | 1 créé |
| Toucher un événement ponctuel | Menu : « Supprimer », « Date exacte… » | 1 supprimé |
| Toucher un point désactivé | « Agrandir ici » | aucun |
| Glisser sans prise en main, molette, pincement, réglette | Déplacer ou zoomer, comme dans Consulter | aucun |

**Bornes d'un déplacement.** Strictement entre le relevé précédent et le suivant de la
même catégorie (1 ms d'écart au moins) ; dans la séance (entre Début, ou la reprise
après une pause, et la pause suivante ou Fin) ; jamais dans une pause : le déplacement
s'arrête au bord. Début, Fin et pauses ne sont pas des cibles.

**Accrochage.** Chronique en dates seules : jour civil. Sinon, pas « rond » le plus
grand qui reste inférieur à la durée d'un pixel (1 ms, 10 ms, 100 ms, 1 s, 10 s, 1 min…).
Aimant à 6 px sur les relevés des autres catégories. Une bulle au-dessus du doigt donne
l'instant, dans le format de l'axe.

**Après chaque action.** Un message dit ce qui a été écrit (« 1 relevé déplacé, de
04:28,0 à 04:41,2 ») avec un bouton « Annuler ». Une annotation posée exactement sur le
changement ou l'événement déplacé (même catégorie, même instant) le suit dans la même
action ; une annotation posée sur un segment qui change d'observable change de ligne
avec lui.

**Limites.** Catégories en arrière-plan : pas de cibles (les passer en traits ou en
frise pour les ajuster). Mode traits verticaux : poignées seulement.

### 3.4 Historique

- Une pile d'**actions** par chronique ouverte, en mémoire (elle ne survit pas à la
  fermeture de la chronique ; pour le long terme il y a les relevés d'origine).
  100 actions au plus.
- Une action = un geste d'ajustement, une création, modification ou suppression
  d'annotation, ou un « Rétablir les relevés d'origine ».
- Boutons « Annuler » et « Rétablir » (Ctrl+Z, Ctrl+Maj+Z ou Ctrl+Y, hors champ de
  saisie et seulement sur la page Graphe et dans l'Atelier), une action à la fois. Le bouton d'historique ouvre la liste des actions (libellé, heure), permet de
  revenir à une action donnée, et propose « Tout annuler » (confirmation qui donne le
  nombre d'actions). Après « Tout annuler », tout reste rétablissable.
- Une nouvelle action après une annulation efface les actions rétablissables.
- L'historique est propre à chaque fenêtre. Avant d'annuler ou de rétablir une action,
  l'état des relevés concernés est comparé à
  celui attendu. S'ils ont été modifiés ailleurs (tableau, autre fenêtre), l'action est
  refusée, l'historique est vidé et un message l'explique. Rien n'est écrasé à
  l'aveugle.

### 3.5 Relevés d'origine

- **Quand.** Pour un type gardé, juste avant d'écrire le premier ajustement fait sur le
  graphe, tous les relevés de la chronique sont copiés dans `meta.originalReadings`.
  Si cette écriture échoue, l'ajustement n'est pas écrit. La copie n'est jamais mise à
  jour ensuite, ni par « Rétablir ».
- **Ce qu'elle contient.** Type, nom, instant, description et ordre de chaque relevé,
  sans identifiant (les identifiants changent quand la chronique passe par un fichier).
- **Un seul jeu de relevés actif.** Le graphe, les statistiques et les exports ne
  lisent que les relevés courants. La copie ne sert qu'à « Voir » et à « Rétablir ».
- **Voir les relevés d'origine.** Deux moyens : l'interrupteur « Avant ajustement »
  superpose le tracé d'origine en pointillé sur le graphe ; le dialogue « Relevés
  d'origine » liste les relevés d'origine en lecture seule, avec la date de la copie et
  un résumé des différences (présents à l'identique, absents aujourd'hui, ajoutés
  depuis).
- **Rétablir.** Un seul lot transactionnel : les relevés courants absents de la copie
  sont supprimés, les relevés de la copie absents aujourd'hui sont recréés, les autres
  ne bougent pas. La comparaison se fait sur le contenu (type, nom, instant,
  description).
- **Relevés ajoutés ou modifiés dans le tableau après la copie.** Ils ne font pas
  partie de l'origine : « Rétablir » les supprime, comme les ajustements faits sur le
  graphe. La confirmation le dit et les compte :

> **Rétablir les relevés d'origine ?**
> Les relevés reviennent à leur état du 24/12/2026 à 15 h 42. 7 relevés modifiés ou
> ajoutés depuis seront supprimés (sur le graphe ou dans le tableau), 5 relevés d'origine
> seront remis. Les annotations sont conservées. Vous pourrez annuler cette action tant
> que la chronique reste ouverte.

- Les entrées « Relevés d'origine » ne s'affichent que si une copie existe.

### 3.6 Annotations

- Deux sortes : **note** (bulle de texte reliée par une flèche à un point du graphe) et
  **zone** (intervalle de temps teinté avec un libellé). Texte brut, 500 caractères au
  plus, 500 annotations au plus par chronique.
- Une note s'affiche en **bulle** (par défaut) ou en **infobulle** : une pastille sur le
  graphe, le texte au survol ou au toucher. À l'export et sur mobile, une infobulle est
  dessinée comme une bulle.
- **Ancrage.** Un instant, plus une ligne (catégorie et, si possible, observable) ou, à
  défaut, une hauteur relative. La position verticale suit le mode d'affichage du
  moment : ligne de l'observable (traits), bandeau (frise), haut de la zone
  (arrière-plan), haut du trait (traits verticaux). Catégorie masquée ou supprimée :
  l'annotation n'est pas affichée et reste dans le fichier.
- La ligne est désignée par identifiant **et** par nom : l'export `.jchronic` retire les
  identifiants, le nom permet de les retrouver à l'import ; un renommage met le nom à
  jour à partir de l'identifiant.
- L'interrupteur « Annotations » les affiche ou les masque (`visible`, enregistré).
  Choisir l'outil Annoter les affiche.
- Outil Annoter : sous-outils « Bulle » et « Zone ». Toucher un point vide pose une
  bulle et ouvre son éditeur (texte, bulle ou infobulle, supprimer) ; en « Zone »,
  prendre la main puis glisser trace l'intervalle. Toucher une annotation ouvre son
  éditeur. On déplace la bulle (décalage), la pointe de la flèche (nouvel ancrage) et
  les bords d'une zone avec la même prise en main que dans Ajuster.
- Dans Consulter et Ajuster, les annotations sont affichées mais ne se modifient pas.

## 4. Données

Tout est dans `meta`, que conservent déjà l'export et l'import `.jchronic`, la
sauvegarde automatique, le cloud, la duplication, le mobile et la 3.1.3 (clés inconnues
gardées). L'API fusionne `meta` au premier niveau : chaque clé est toujours réécrite en
entier, par la file `observationGraphMetaPersistQueue`.

```jsonc
"annotations": {
  "v": 1,
  "visible": true,
  "items": [
    { "id": "a_k3f9x2", "kind": "note", "at": 1798120000000,
      "row": { "categoryId": "12", "category": "Lieu", "observableId": "31", "observable": "Salon" },
      "text": "Pause au salon", "show": "always", "offset": { "dx": -120, "dy": 60 } },
    { "id": "a_p0q1r7", "kind": "zone", "at": 1798120000000, "to": 1798120600000,
      "row": { "categoryId": "12", "category": "Lieu" }, "text": "Préparation" },
    { "id": "a_z8", "kind": "note", "at": 1798120000000, "y": 0.4, "text": "Sans ligne" }
  ]
},
"readingsAdjustment": { "v": 1, "acceptedAt": "2026-12-24T14:42:00.000Z" },
"originalReadings": {
  "v": 1, "frozenAt": "2026-12-24T14:42:10.000Z", "count": 214,
  "readings": "{\"names\":[\"Cuisine\",\"Salon\"],\"rows\":[[\"start\",null,1798120000000,null,null],[\"data\",0,1798120004000,null,null]]}"
}
```

- `at` et `to` sont des millisecondes dans le même repère que les relevés.
- Lecture tolérante : champs inconnus d'un élément conservés ; éléments d'une sorte
  inconnue conservés tels quels et non affichés ; `v` supérieur à 1 : affichage de ce
  qui est compris, aucune écriture (lecture seule, signalée).
- `originalReadings.readings` est une chaîne JSON compacte (dictionnaire de noms et
  lignes `[type, index du nom, ms, description, ordre]`) : une seule valeur pour la
  réactivité du front, environ 40 octets par relevé.
- Les listes de chroniques de l'API (`findAllForUser`, pagination) retirent
  `meta.originalReadings` ; l'ouverture d'une chronique (`findOne`) la renvoie.

## 5. Architecture

Principe : **les règles dans `@actograph/core`** (pures, testées avec Jest), **la
géométrie et les gestes dans `@actograph/graph`**, **l'orchestration dans le front**
(écriture, historique, dialogues). Le moteur ne connaît ni les types de chronique ni les
règles d'édition : il reçoit des cibles avec leurs bornes et rend des intentions.

### 5.1 `@actograph/core`

```
packages/core/src/
  annotations/        types.ts, read-write.ts, rows.ts, follow.ts, table.ts, index.ts
  graph-adjust/       types.ts, model.ts, plan.ts, snap.ts, batch.ts, history.ts, index.ts
  original-readings/  snapshot.ts, restore.ts, consent.ts, index.ts
  chronicle-types/    registry.ts (+ graphEditing), resolve.ts (+ resolveGraphEditingPolicy)
```

Annotations :

```ts
export type AnnotationKind = 'note' | 'zone';
export interface AnnotationRow { categoryId?: string; category: string; observableId?: string; observable?: string }
export interface AnnotationItem {
  id: string; kind: AnnotationKind; at: number; to?: number;
  row?: AnnotationRow; y?: number; text: string;
  show?: 'always' | 'hover'; offset?: { dx: number; dy: number };
  [extra: string]: unknown;
}
export interface AnnotationsState {
  v: number; visible: boolean; items: AnnotationItem[];
  opaque: unknown[];                 // éléments non compris, réécrits tels quels
  extra: Record<string, unknown>;    // clés inconnues du conteneur
  readOnly: boolean;                 // v > ANNOTATIONS_VERSION
}
export function readAnnotations(meta: unknown): AnnotationsState;
export function writeAnnotations(state: AnnotationsState): Record<string, unknown>;
export function addAnnotation(state, item): AnnotationsResult;      // refuse au plafond
export function updateAnnotation(state, id, patch): AnnotationsResult;
export function removeAnnotation(state, id): AnnotationsResult;
export function reconcileAnnotationRows(state, protocol): { state: AnnotationsState; changed: boolean };
export interface ResolvedAnnotation {
  id: string; kind: AnnotationKind; atMs: number; toMs?: number;
  categoryId?: string; observableName?: string; yRatio?: number;
  text: string; show: 'always' | 'hover'; offset: { dx: number; dy: number };
}
export function resolveAnnotationsForGraph(state, protocol): ResolvedAnnotation[];
export function followReadingMove(state, move: { categoryId: string; fromMs: number; toMs: number }): { state; changed };
export function followObservableChange(state, change: { categoryId: string; from: string; to: string; startMs: number; endMs: number | null }): { state; changed };
export function shiftAnnotations(state, deltaMs: number): AnnotationsState;
export function mergeAnnotations(sources: Array<{ state: AnnotationsState; shiftMs?: number }>): AnnotationsState;
export function annotationsToTable(state, options: { formatTime(ms: number): string }): string[][];
```

Ajustement :

```ts
export type ReadingBatchOperation =
  | { type: 'create'; key: string; reading: { type: string; name: string | null; dateTime: Date; description?: string | null; sortOrder?: number | null } }
  | { type: 'update'; readingId: string; patch: { name?: string; dateTime?: Date; description?: string | null; sortOrder?: number | null } }
  | { type: 'delete'; readingId: string };
export function rangeOperationsToBatch(operations: readonly RangeOperation[]): ReadingBatchOperation[];

export interface AdjustMark {
  id: string;                    // référence du relevé (getReadingRef)
  kind: 'change' | 'end' | 'event';
  categoryId: string; observableName: string; previousObservableName: string | null;
  atMs: number; minMs: number; maxMs: number;   // bornes incluses
}
export interface AdjustSegment {
  id: string;                    // identifiant de la plage (StateRange.id)
  categoryId: string; observableName: string;
  startMs: number; endMs: number | null;
  startMarkId: string | null; endMarkId: string | null;
  minDeltaMs: number; maxDeltaMs: number;       // 0 et 0 : non déplaçable en entier
}
export interface AdjustModel {
  ranges: StateRanges;
  marks: AdjustMark[]; segments: AdjustSegment[];
  categories: Array<{ categoryId: string; continuous: boolean; observableNames: string[] }>;
  /** Intervalles où un relevé peut être posé (séances hors pauses). */
  spans: Array<{ startMs: number; endMs: number | null }>;
}
export function buildAdjustModel(readings: readonly IReading[], protocol: readonly IProtocolItem[]): AdjustModel;

export type AdjustAction =
  | { kind: 'move-mark'; markId: string; toMs: number }
  | { kind: 'move-segment'; segmentId: string; deltaMs: number }
  | { kind: 'change-observable'; segmentId: string; observableName: string }
  | { kind: 'switch-from'; categoryId: string; atMs: number; observableName: string }
  | { kind: 'insert-passage'; categoryId: string; observableName: string; startMs: number; endMs: number }
  | { kind: 'delete-segment'; segmentId: string }
  | { kind: 'add-event'; categoryId: string; observableName: string; atMs: number }
  | { kind: 'delete-event'; markId: string };
export type AdjustRefusal = 'unknown-target' | 'out-of-bounds' | 'in-pause' | 'no-change' | 'not-movable' | RangeEditErrorCode;
export interface AdjustSummary { code: string; counts: { created: number; updated: number; deleted: number }; params: Record<string, string | number> }
export type AdjustPlan =
  | { ok: true; operations: ReadingBatchOperation[]; summary: AdjustSummary;
      follow: Array<{ kind: 'move'; categoryId: string; fromMs: number; toMs: number }
                  | { kind: 'observable'; categoryId: string; from: string; to: string; startMs: number; endMs: number | null }> }
  | { ok: false; reason: AdjustRefusal };
export function planAdjust(model: AdjustModel, action: AdjustAction): AdjustPlan;
export function snapAdjustTime(ms: number, options: { msPerPixel: number; dateOnly: boolean; magnets: readonly number[]; magnetPx: number; min: number; max: number }): number;
```

`planAdjust` s'appuie sur `planRangeEdit` et `planRangeDelete` pour tout ce qui touche
aux plages (changement d'observable, passage, suppression) et n'écrit sa propre logique
que pour les déplacements d'un relevé. Aucune opération ne touche Début, Fin ou une
pause.

Historique :

```ts
export interface ReadingSnapshot { ref: string; type: string; name: string | null; ms: number; description: string | null; sortOrder: number | null }
export interface HistoryEntry {
  id: string; at: number; label: AdjustSummary;
  readings?: { before: ReadingSnapshot[]; after: ReadingSnapshot[] };   // relevés touchés seulement
  meta?: { before: Record<string, unknown>; after: Record<string, unknown> }; // clés de meta entières (undefined = absente)
}
export interface HistoryState { entries: HistoryEntry[]; cursor: number; aliases: Record<string, string> }
export function createHistory(): HistoryState;
export function pushHistory(state, entry, limit?: number): HistoryState;
export function buildReadingsChange(before: readonly IReading[], operations: readonly ReadingBatchOperation[], createdRefs: Record<string, string>): { before: ReadingSnapshot[]; after: ReadingSnapshot[] };
export type HistoryStep =
  | { ok: true; operations: ReadingBatchOperation[]; metaPatch: Record<string, unknown> | null; entry: HistoryEntry }
  | { ok: false; reason: 'empty' | 'stale' };
export function planHistoryStep(state, direction: 'undo' | 'redo', current: readonly IReading[]): HistoryStep;
export function commitHistoryStep(state, direction, createdRefs: Record<string, string>): HistoryState;
```

Un relevé supprimé puis recréé par une annulation reçoit un nouvel identifiant :
`aliases` fait suivre les références des autres actions de la pile.

Relevés d'origine :

```ts
export interface OriginalReading { type: string; name: string | null; ms: number; description: string | null; sortOrder: number | null }
export function freezeOriginalReadings(readings: readonly IReading[], now: Date): Record<string, unknown>;
export function readOriginalReadings(meta: unknown): { frozenAt: Date; readings: OriginalReading[] } | null;
export function stripOriginalReadings<T extends Record<string, unknown> | null | undefined>(meta: T): T;
export interface OriginalDiff { kept: number; missing: OriginalReading[]; extra: Array<{ ref: string; reading: IReading }> }
export function diffWithOriginal(original: readonly OriginalReading[], current: readonly IReading[]): OriginalDiff;
export function planRestoreOriginal(original: readonly OriginalReading[], current: readonly IReading[]): ReadingBatchOperation[];
export function readAdjustmentConsent(meta: unknown): { acceptedAt: Date } | null;
export function writeAdjustmentConsent(now: Date): Record<string, unknown>;
```

### 5.2 `@actograph/graph`

```
packages/graph/src/
  interaction/   types.ts, ToolController.ts, hold-to-grab.ts, grab-zones.ts
  adjust/        AdjustTool.ts, AdjustOverlay.ts, adjust-preview.ts
  annotations/   AnnotationOverlay.ts, AnnotateTool.ts, annotation-layout.ts
  ghost/         GhostOverlay.ts
```

- `ToolController` reçoit les événements pointeur du canevas **avant** le déplacement
  du graphe. Il interroge l'outil actif : si l'outil prend le geste, le pointeur est
  capturé et les deux chemins de déplacement existants (Pointer Events et Touch Events)
  sont neutralisés jusqu'au relâchement ; sinon le comportement actuel s'applique sans
  changement. En `view`, le contrôleur ne fait rien : la page Graphe d'aujourd'hui et
  le mobile ne changent pas.
- `hold-to-grab.ts` (minuterie, tolérance, anneau de progression) et `grab-zones.ts`
  (zones de saisie, groupes denses) sont des modules purs, testés sans Pixi.
- Tous les éléments d'outil sont dans des calques **écran** d'`overlayRoot`, sur le
  modèle de `FriezeLabelOverlay` : `sync()` après un dessin de scène,
  `syncPositions()` à chaque reprojection. Pendant un glisser, seul le calque d'aperçu
  est redessiné (un masque de la couleur du fond sur la partie touchée, puis la forme à
  sa nouvelle place) : ni `setData` ni `draw` avant le relâchement. L'aperçu reste
  affiché jusqu'au dessin qui suit l'écriture, ou est retiré si elle échoue.
- Exports : les calques d'outil (poignées, aperçu, tracé d'origine, pastilles) sont
  masqués le temps de l'export ; le calque d'annotations est exporté si l'option
  `annotations` n'est pas `false`, avec les infobulles dessinées en bulles. Il n'utilise
  que `Graphics` et `Text`, que l'export SVG sait écrire.

API publique ajoutée à `PixiApp` :

```ts
type GraphToolId = 'view' | 'adjust' | 'annotate';
setTool(tool: GraphToolId, options?: { annotationKind?: 'note' | 'zone' }): void;
setAdjustTargets(targets: AdjustTargets | null): void;   // marques, segments, catégories, bornes
setAdjustOptions(options: { snapTime?(ms: number, ctx: { msPerPixel: number; min: number; max: number; categoryId: string }): number; formatTime?(ms: number): string }): void;
clearAdjustPreview(): void;
setAnnotations(items: ResolvedAnnotation[], options?: { visible?: boolean; interactive?: boolean }): void;
setAnnotationsVisible(visible: boolean): void;
setGhostReadings(readings: IReading[] | null): void;
exportAsImage(format, quality, options?: { annotations?: boolean /* + options existantes */ });
exportAsSvg(options?: { annotations?: boolean /* + options existantes */ });
```

Événements ajoutés à `PixiApp.events` :

```ts
adjustTap:   { target: { kind: 'segment' | 'mark' | 'row' | 'dense' | 'none'; id?: string; categoryId?: string; observableName?: string; timeMs: number; clusterRange?: { startMs: number; endMs: number } }; client: { x: number; y: number }; pointerType: string }
adjustDrop:  { gesture: 'move-mark' | 'move-segment' | 'change-row' | 'passage'; id?: string; categoryId: string; observableName?: string; toMs?: number; deltaMs?: number; startMs?: number; endMs?: number }
adjustDensity: { denseGroups: number; offered: number }
annotationTap:    { id: string; client: { x: number; y: number } }
annotationCreate: { kind: 'note' | 'zone'; atMs: number; toMs?: number; categoryId?: string; observableName?: string; yRatio?: number; client: { x: number; y: number } }
annotationChange: { id: string; patch: { atMs?: number; toMs?: number; categoryId?: string | null; observableName?: string | null; yRatio?: number; offset?: { dx: number; dy: number } } }
```

Le moteur dépend déjà de `@actograph/core` : il en importe les types
(`ResolvedAnnotation`, `AdjustMark`, `AdjustSegment`), pas les règles.

### 5.3 Front

```
front/src/composables/graph-tools/
  use-graph-tools.ts          outil courant, sous-outil, disponibilité (état partagé)
  use-graph-history.ts        pile d'actions (enveloppe réactive de core), annuler, rétablir, tout annuler
  use-readings-batch.ts       écriture d'un lot + entrée d'historique + suivi des annotations
  use-graph-adjusting.ts      cibles vers le moteur, adjustTap et adjustDrop, menus, messages
  use-adjust-consent.ts       avertissement, « Ajuster une copie »
  use-original-readings.ts    copie, différences, rétablir, tracé « Avant ajustement »
  use-graph-annotations.ts    état, réconciliation, écriture, événements du moteur
front/src/components/graph-tools/
  GraphToolsBar.vue           Consulter | Ajuster | Annoter, Annuler, Rétablir, historique,
                              Annotations, Avant ajustement, menu Relevés d'origine
  AdjustConsentDialog.vue, AdjustSegmentMenu.vue, AdjustFeedback.vue,
  HistoryMenu.vue, OriginalReadingsDialog.vue, RestoreOriginalDialog.vue,
  AnnotationEditor.vue
front/src/i18n/{fr,en-US}/graph-tools.ts, graph-annotations.ts
```

- `observation.readings.methods.applyReadingsBatch(operations)` généralise
  `applyRangeOperations` (création de tout type, description, ordre) et renvoie les
  références créées ; `applyRangeOperations` lui délègue. L'éditeur de plage et
  l'éditeur d'événement passent par `use-readings-batch`, donc leurs écritures entrent
  aussi dans l'historique.
- `GraphToolsBar` est le seul composant de barre d'outils ; `GraphToolbar.vue` (page
  Graphe) et `AtelierDisplayBar.vue` (Atelier) l'incluent. Toute la logique est dans
  les composables, branchés une fois dans `GraphCore.vue` et `use-graph.ts`. L'Atelier
  garde sa liste blanche d'imports (`atelier-guard.test.ts`, à compléter).
- `use-graph-plot-editing.ts` (clic sur le tracé) est remplacé par
  `use-graph-adjusting.ts` : en type libre, un toucher ouvre le même éditeur
  qu'aujourd'hui par le présentateur de l'écran.
- Exports d'image : case « Avec les annotations » (cochée si elles sont affichées).
  Export tabulaire : feuille « Annotations » (Instant, Fin, Sorte, Catégorie,
  Observable, Texte, Affichage) ; à l'import, les feuilles auxiliaires sont ignorées
  sans poser de question.
- `useChronicleType().convertTo` applique `shiftAnnotations` quand la base de temps
  change.

### 5.4 API

- `merge()` : la chronique fusionnée reprend les annotations des sources
  (`mergeAnnotations`, même décalage de temps que les relevés, identifiants
  dédoublonnés, lignes réconciliées par nom avec le protocole fusionné). Elle ne
  reprend ni l'acceptation ni les relevés d'origine.
- `findAllForUser` et la pagination retirent `meta.originalReadings`.
- Aucune migration, aucun changement d'entité.

### 5.5 Mobile

`mobile/src/composables/use-graph/index.ts` appelle
`setAnnotations(resolveAnnotationsForGraph(...), { interactive: false })` : annotations
affichées (infobulles en bulles) si `visible`, rien à modifier. `meta` est conservé
tel quel par le mobile. Aucune publication mobile dans ce lot.

## 6. Lots et répartition

Un seul arbre de travail, sur la branche `feat/ajuster-annoter-graphe`. Chaque agent
ne modifie que ses dossiers et ne fait **aucune opération git** : le pilote relit et
commite. Le pilote pose d'abord le **commit de contrats** : ce plan, les types et les
signatures ci-dessus (corps vides), les fichiers i18n vides déjà enregistrés.

| Lot | Agent | Contenu | Fichiers |
|---|---|---|---|
| A1 | Opus 5.6 | Règles d'ajustement, historique, relevés d'origine, politique par type | `packages/core/src/{graph-adjust,original-readings,chronicle-types}` et leurs tests |
| A2 | Sonnet 5.6 | Règles des annotations ; API (fusion, listes allégées) | `packages/core/src/annotations`, `api/src/core/observations` |
| B1 | Opus 5.6 | Contrôleur d'outils et branchement dans `PixiApp` (seul à modifier `pixi-app/index.ts`), prise en main, zones de saisie, options d'export | `packages/graph/src/{interaction,pixi-app,engine}` |
| B2 | Sonnet 5.6 | Calque d'annotations, outil Annoter, tracé d'origine | `packages/graph/src/{annotations,ghost}` |
| C | Opus 5.6 | Outils, disponibilité, avertissement, lot de relevés, historique, relevés d'origine, barre d'outils, Atelier | `front/src/composables/graph-tools` (sauf annotations), composants, `GraphCore.vue`, `use-graph.ts`, barres |
| D | Sonnet 5.6 | Annotations côté front, éditeur, exports, Excel, conversion, mobile, documentation | `use-graph-annotations.ts`, `AnnotationEditor.vue`, services d'export, `mobile/`, `docs/` |
| G | Opus 5.6 | Gestes de l'outil Ajuster (`AdjustTool`, `AdjustOverlay`, aperçu), `use-graph-adjusting`, menus et messages | `packages/graph/src/adjust`, front correspondant |

Ordre : A1, A2, B1 et B2 en parallèle ; puis C, D et la partie moteur de G en
parallèle ; puis la partie front de G ; puis intégration, vérifications, revue.

## 7. Tests et critères d'acceptation

**Core (Jest).**

- `planAdjust` : chaque geste du tableau, avec et sans fin explicite, premier et
  dernier segment, plage ouverte, bornes (voisins, pause, Début, Fin), doublons après
  changement d'observable, refus. Propriété vérifiée sur des jeux aléatoires : après
  toute action acceptée, `readingsToRanges` ne contient ni plage vide ni relevé hors
  séance, et Début, Fin, pauses sont intacts.
- Historique : annuler puis rétablir redonne exactement les mêmes relevés pour chaque
  action ; suite de 20 actions annulée en entier ; alias après suppression recréée ;
  état périmé refusé ; nouvelle action après annulation ; plafond.
- Relevés d'origine : aller-retour de la copie ; lecture tolérante ; différences et
  plan de rétablissement (doublons exacts, relevés identiques conservés) ; appliquer le
  plan redonne le jeu d'origine.
- Annotations : lecture tolérante (champs et sortes inconnus conservés à l'écriture,
  `v` supérieur en lecture seule), plafonds, réconciliation par identifiant puis par
  nom, suivi d'un relevé déplacé, décalage, fusion, tableau.
- Registre : chaque type a une politique ; les gardes existantes passent.

**Moteur (Jest).** Disposition des bulles (dans le cadre, selon le mode d'affichage) ;
zones de saisie et groupes denses (jamais deux zones offertes qui se touchent) ; prise
en main (minuterie, tolérance, annulation, second doigt) ; aucun `draw` pendant un
glisser ; exports PNG et SVG avec et sans annotations, sans calque d'outil ; outil
`view` : comportement identique à aujourd'hui (tests existants inchangés).

**Front (Jest).** Disponibilité (`recording`, `consent`, `locked`) ; lot de relevés et
historique ; copie écrite avant le premier ajustement, ajustement abandonné si elle
échoue ; confirmation de rétablissement (comptes) ; gardes de types et de l'Atelier.

**API (Jest).** Fusion avec annotations ; listes sans `originalReadings` ; `findOne`
avec.

**Bout en bout (Playwright, Chromium, Firefox, WebKit).** Nouveau fichier
`e2e/web/ajuster-annoter.spec.cjs` : accepter l'avertissement, déplacer un changement,
vérifier le relevé, annuler, rétablir ; poser une annotation, recharger, la masquer ;
rétablir les relevés d'origine ; export et réimport `.jchronic` avec annotations.
`atelier.spec.cjs` et `parcours.spec.cjs` passent sans modification de leurs gestes.

**À l'écran, avant fusion.** Page Graphe et Atelier, en traits, frise et arrière-plan ;
fenêtre étroite (412 px) avec toucher simulé : un balayage ne modifie rien, la prise en
main fonctionne, le pincement zoome ; export PNG, SVG et Excel ouverts et vérifiés ;
chronique ouverte dans le rendu mobile.

**Compatibilité.** Un `.jchronic` produit par cette version, relu par un test avec la
logique d'import de la 3.1.3 (clés inconnues de `meta` conservées), ne perd ni les
annotations ni les relevés d'origine. Une chronique sans ces clés se comporte comme
avant.

## 8. Points vérifiés dans le code avant d'écrire ce plan

- `PATCH /observations/:id` fusionne `meta` au premier niveau (`mergeMeta`) : écrire une
  clé ne touche pas les autres, et une liste allégée ne peut pas effacer la copie.
- Une chronique s'ouvre par `findOne` ; les listes ne servent qu'à l'affichage.
- L'export `.jchronic` retire les identifiants du protocole et des relevés : d'où la
  référence par nom des annotations et la comparaison par contenu des relevés d'origine.
- `POST /observations/readings/batch` est transactionnel et accepte tout type de relevé,
  la description et l'ordre : « Rétablir » tient en un lot.
- La fusion crée la chronique sans `meta` : à corriger pour les annotations.
- Le mobile dessine avec le même `PixiApp`, en `interactive: false`, et conserve `meta`.
- L'export PNG rend toute la scène, l'export SVG parcourt `Graphics`, `Text` et
  `TilingSprite` et exclut déjà le calque de survol : même mécanisme pour les calques
  d'outil.
- Le canevas a deux chemins de déplacement (Pointer Events et Touch Events) : un outil
  qui prend un geste doit neutraliser les deux.
- La duplication passe par un export puis un import : la copie garde `meta`, donc les
  annotations.

## 9. Solutions de repli

- Si l'aperçu par calque ne rend pas bien un cas (frise à motifs, traits verticaux), ce
  cas affiche pendant le glisser la seule poignée et la bulle de temps, et le tracé se
  met à jour au relâchement. Le geste reste fluide, l'écriture est la même.
- Si le tracé « Avant ajustement » pose un problème de rendu dans un mode d'affichage,
  il est limité aux modes où il est juste ; le dialogue « Relevés d'origine » suffit à
  les voir.
- Barre d'outils en fenêtre étroite : elle passe sur deux lignes, libellés remplacés
  par les icônes sous 600 px, cibles de 40 px au moins.

## 10. Risques

| Risque | Parade |
|---|---|
| Modifier par erreur des relevés d'une observation en direct | Outil Consulter par défaut, avertissement, prise en main, copie d'origine, historique |
| Régression des gestes existants (déplacement, zoom, clic) | En `view` le contrôleur ne fait rien ; tests du moteur et e2e existants inchangés |
| Deux écritures concurrentes (synchronisation des relevés et lot) | Un seul chemin d'écriture (`applyReadingsBatch`, qui attend la synchronisation) ; `meta` par la file existante |
| Historique incohérent après une modification dans le tableau | Vérification de l'état attendu avant chaque annulation, sinon refus et pile vidée |
| `meta` trop gros | Copie compacte, retirée des listes ; plafond de 500 annotations |
| Annotations orphelines (catégorie supprimée, renommée, fichier importé) | Double référence identifiant et nom, réconciliation, non affichées mais gardées |
| Graphe dense au doigt | Zones jamais superposées, groupes denses, « Zoomer ici » |
