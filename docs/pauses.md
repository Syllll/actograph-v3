# Gestion des pauses

Référence pour ActoGraph bureau 3.1.3. Une pause suspend l'enregistrement de la session en cours. Les états continus traversent les pauses. Le graphe représente l'intervalle de pause par une couche grise superposée aux tracés.

## Mettre en pause, reprendre ou terminer

Dans la barre de la page **Observation**, **Démarrer** ouvre une session, **Pause** la suspend et **Reprendre** la poursuit. **Terminer** reste disponible pendant la pause. Après confirmation, cette action crée un relevé de fin et lance la correction automatique. La barre de saisie manuelle affiche une notice et laisse la saisie des marqueurs de session à la table des relevés.

La barre distingue **Aucune observation en cours**, **Observation en cours** et **Observation en pause**. Elle utilise l'état de la session dans la fenêtre courante. À la réouverture d'une chronique, les anciens marqueurs restent dans la table et la barre revient à l'état initial. Voir [le parcours bureau](desktop.md#enregistrer-une-observation).

| Comportement | Calendrier | Chronomètre | Chronomètre avec vidéo |
|---|---|---|---|
| Horloge pendant la pause | Heure courante sous un voile avec cadenas | Durée figée | Temps de lecture, modifiable en déplaçant la tête de lecture |
| Boutons d'observables pendant la pause | Verrouillés | Actifs au temps figé | Actifs au temps de lecture |
| Relevés créés par Pause et Reprendre | Début et fin de pause aux heures réelles | Début et fin de pause au temps du chronomètre | Aucun marqueur de pause automatique |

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

Les marqueurs `PAUSE_START` et `PAUSE_END` laissent les tracés continus et ne dessinent pas de points. `STOP` ferme la série de la session. Une paire de pause de durée positive dessine un rectangle gris opaque sur toute la hauteur de la zone de données. Le moteur calcule la géométrie dans `computePauseOverlayRects()` et l'applique via `PauseOverlayLayer`, au-dessus des segments.

L'option `IGraphRenderOptions.maskPauses` vaut `false` par défaut, ce qui affiche la couche des pauses. La valeur `true` masque cette couche. Le réglage est disponible dans l'API du moteur de rendu. Voir [graphiques](graph.md#pauses).

## Statistiques

Les durées d'observables excluent leur chevauchement avec les pauses. Le camembert de catégorie ajoute un secteur **Pause** si la durée correspondante est positive. Le décompte des événements ponctuels reste identique. Pour une vidéo, seules les paires saisies ou importées peuvent constituer une période de pause.

Le bureau utilise `treatPausesAsSeparateState: true` dans `use-statistics`. Les calculs de chevauchement et de soustraction des pauses vivent dans `packages/core/src/statistics/period-calculator.ts`.

## Sources dans le code

- Barre de session et verrouillage des observables dans `front/src/pages/userspace/observation/_components/ObservationSessionBar.vue` et `_components/buttons-side/Index.vue`.
- Timer et marqueurs dans `front/src/composables/use-observation/index.ts` et `use-readings.ts`.
- Correction dans `packages/core/src/utils/reading-auto-correct.ts`.
- Tracés et couche de pause dans `packages/graph/src/utils/continuous-segments.utils.ts`, `utils/pause-overlay.utils.ts` et `layers/PauseOverlayLayer.ts`.
