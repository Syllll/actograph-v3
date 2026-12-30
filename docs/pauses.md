# Gestion des pauses

Ce guide décrit le code de `main`. Ce qui n’est pas encore dans la version officielle est signalé dans la [page produit](product.md#ce-qui-est-disponible-ce-qui-est-en-test).

Une pause suspend l'enregistrement de la session en cours. Les états continus traversent les pauses. Le graphe représente l'intervalle de pause par une couche gris très clair superposée aux tracés.

## Mettre en pause, reprendre ou terminer

Dans la barre de la page **Observation**, **Démarrer** ouvre une session, **Pause** la suspend et **Reprendre** la poursuit. **Terminer** reste disponible pendant la pause. Après confirmation, cette action crée un relevé de fin et lance la correction automatique. La barre de saisie manuelle affiche une notice et laisse la saisie des marqueurs de session à la table des relevés.

La barre distingue **Aucune observation en cours**, **Observation en cours** et **Observation en pause**. Elle utilise l'état de la session dans la fenêtre courante. À la réouverture d'une chronique, les anciens marqueurs restent dans la table et la barre revient à l'état initial. Voir [le parcours bureau](desktop.md#enregistrer-une-observation).

| Comportement | Calendrier | Chronomètre | Chronomètre avec vidéo |
|---|---|---|---|
| Horloge pendant la pause | Heure courante sous un voile avec cadenas | Durée figée | Temps de lecture, modifiable en déplaçant la tête de lecture |
| Boutons d'observables pendant la pause | Verrouillés | Actifs au temps figé | Actifs au temps de lecture |
| Relevés créés par Pause et Reprendre | Début et fin de pause aux heures réelles | Début et fin de pause au temps du chronomètre | Aucun marqueur de pause automatique |

Après **Terminer**, **Démarrer** ouvre une nouvelle séance dans la même chronique. Au chronomètre sans vidéo, le temps reprend 1 ms après le dernier relevé (`resolveChronometerStartElapsed`) : repartir de zéro mêlerait les relevés des deux séances.

À la fin de la vidéo, l'observation passe en pause. Pour clôturer la session et appliquer la correction automatique, cliquer sur **Terminer**.

## Relevés et périodes

| Action | Méthode | Marqueur |
|---|---|---|
| Démarrer | `startTimer()` | `START` (`start`) |
| Suspendre | `pauseTimer()` | `PAUSE_START` (`pause_start`) hors vidéo |
| Reprendre la session | `startTimer()` | `PAUSE_END` (`pause_end`) hors vidéo |
| Terminer | `stopTimer()` | `STOP` (`stop`) |

`calculatePausePeriods()` parcourt les relevés par heure et clôt un intervalle quand une fin de pause suit un début. Un début sans fin et une fin sans début ne forment aucun intervalle. Si plusieurs débuts se suivent, le calcul retient le dernier. Deux marqueurs au même instant, notamment avec un chronomètre figé, donnent une période de durée nulle.

La [correction automatique](reading.md#correction-automatique) peut retirer des débuts de pause sans fin correspondante ou ajouter un marqueur synthétique avant une fin de pause isolée. Vérifier les marqueurs dans la table si le rendu ou les durées semblent incohérents.

## Graphe

Les marqueurs `PAUSE_START` et `PAUSE_END` laissent les tracés continus et ne dessinent pas de points. `STOP` ferme la série de la session. Une paire de pause de durée positive dessine un rectangle gris très clair, opaque, sur toute la hauteur de la zone de données. Le moteur calcule la géométrie dans `computePauseOverlayRects()` et l'applique via `PauseOverlayLayer`, au-dessus des segments.

Le temps entre deux séances (d'une Fin au Début suivant, quand on clique sur **Terminer** puis de nouveau sur **Démarrer**) est dessiné avec le même gris : rien n'y a été observé. Cette bande vient de `getGraphSessionGaps()` et passe sous toutes les autres couches, pour ne cacher aucun relevé isolé. Jusqu'à la version de test 3.1.19, cette zone restait blanche.

L'option `IGraphRenderOptions.maskPauses` vaut `false` par défaut, ce qui affiche les bandes grises (pauses et temps entre deux séances). La valeur `true` les masque. Le réglage est disponible dans l'API du moteur de rendu. Voir [graphiques](graph.md#pauses).

## Statistiques

Chaque chronique a un réglage **Compter les pauses**, dans la barre de la page **Statistiques**. Il n'est proposé que si la chronique contient au moins une pause, et il est enregistré avec elle (`observation.meta.pausesInStatistics`, `counted` ou `excluded`).

| | Pauses comptées (défaut) | Pauses exclues |
|---|---|---|
| Durée d'un état en cours pendant une pause | La pause en fait partie, comme sur le graphe où le tracé la traverse | Le temps de pause en est retiré |
| Durée de référence des pourcentages | Toute la durée, du début à la fin | La durée sans les pauses |
| Occurrences, événements ponctuels | Inchangés | Inchangés |
| Condition « on » ou « off » des statistiques conditionnelles | Un état en cours reste « on » pendant la pause | De même ; seul le temps de pause est retiré des durées |

Le même choix vaut pour la vue globale, la vue par catégorie, les statistiques conditionnelles, les camemberts et l'export : les pourcentages d'un camembert sont ceux du tableau et de l'export. Le camembert n'a pas de part « Pause » ; une ligne sous le diagramme rappelle la durée des pauses et si elle est comptée ou exclue. La vue globale garde les lignes « Durée d'observation (sans pauses) », « Nombre de pauses » et « Durée totale des pauses », suivies de la ligne « Pauses » qui dit ce qu'elles deviennent. Les feuilles d'export par catégorie se terminent par la même information. Dans les statistiques conditionnelles, la « durée lorsque les conditions sont valides » suit le réglage : pauses exclues, elle ne compte pas le temps de pause de la fenêtre filtrée. Le réglage ne change aucune occurrence, dans les statistiques conditionnelles non plus : jusqu'à la version 3.3.2, un état en cours y passait « off » pendant une pause exclue, et des occurrences étaient comptées sous la mauvaise condition.

Exemple : dix minutes d'observation, l'état A de 10:01 à 10:05 avec une pause de 10:03 à 10:04. Pauses comptées, A dure 4 minutes, soit 40 % de 10 minutes. Pauses exclues, A dure 3 minutes, soit 33 % de 9 minutes.

Le calcul est fait par l'API (`GET …/statistics/general`, `…/category/:id`, `POST …/conditional`, paramètre `includePauses=true|false`). Sans paramètre, l'API suit le réglage de la chronique, donc compte les pauses par défaut. Les calculs de chevauchement et de soustraction vivent dans `packages/core/src/statistics/period-calculator.ts`. Pour une vidéo, seules les paires saisies ou importées peuvent constituer une période de pause.

Jusqu'à la version 3.1.10, les pauses étaient toujours exclues des durées, et le camembert ajoutait une part « Pause » calculée sur une autre base que les tableaux. Une chronique avec des pauses affiche donc par défaut des durées d'état un peu plus longues et des pourcentages différents : désactiver « Compter les pauses » retrouve les durées d'avant.

## Sources dans le code

- Barre de session et verrouillage des observables dans `front/src/pages/userspace/observation/_components/ObservationSessionBar.vue` et `_components/buttons-side/Index.vue`.
- Timer et marqueurs dans `front/src/composables/use-observation/index.ts` et `use-readings.ts`.
- Correction dans `packages/core/src/utils/reading-auto-correct.ts`.
- Tracés et couche de pause dans `packages/graph/src/utils/continuous-segments.utils.ts`, `utils/pause-overlay.utils.ts` et `layers/PauseOverlayLayer.ts`.
