# Statistiques

La page **Statistiques** calcule durées et occurrences à partir des relevés d'une chronique. Elle propose trois onglets. Ce qui n'est pas dans la version officielle est signalé dans la [page produit](product.md#ce-qui-est-disponible-ce-qui-est-en-test).

## Les trois vues

| Onglet | Contenu |
|---|---|
| **Vue globale** | Durée totale, durée sans pauses, nombre de relevés, nombre et durée des pauses. Puis, par catégorie, le nombre d'observables utilisés et la durée. Quand le protocole a des groupes, les mêmes chiffres par groupe. |
| **Par catégorie** | Pour chaque observable, la part du temps, la durée et le nombre d'occurrences. Camembert et histogramme. |
| **Statistiques conditionnelles** | Une catégorie à analyser, sous conditions : un ou plusieurs observables « on » ou « off », reliés par ET ou OU, sur une période facultative. |

Un [projet](features/projets.md#statistiques-du-projet) porte les mêmes noms d'onglets et fait les mêmes calculs, chronique par chronique, avant d'en faire la moyenne.

## Règles de calcul

- **Bornes** : du premier Début à la dernière Fin, comme le [graphe](graph.md#sessions-prises-en-compte). Les relevés situés entre une Fin et le Début suivant sont écartés.
- **Catégorie continue** : un observable est « on » de son relevé au relevé suivant de la même catégorie, à sa [fin explicite](protocol.md#groupes-fin-explicite-et-nouveaux-éléments) ou à la Fin de la session.
- **Catégorie ponctuelle** : seules les occurrences sont comptées. La durée s'affiche « — ».
- **Dernier instant** : un événement noté à l'instant exact de la Fin d'une séance est compté, dans toutes les vues, avec les conditions valides juste avant cette Fin.
- **Pauses** : le réglage **Compter les pauses** s'applique de la même façon aux trois vues et à l'export : il ne change que les durées et les pourcentages, jamais les occurrences ni l'état « on » ou « off » d'un observable. Voir [pauses](pauses.md#statistiques).
- **Temps entre les séances** : l'intervalle entre une Fin et le Début suivant compte dans la durée totale, où il apparaît « Non renseigné ». Le réglage **Compter le temps entre les séances** (`meta.sessionGapsInStatistics`), affiché seulement s'il y en a, permet de l'exclure : les pourcentages portent alors sur les séances seules. Les durées des états et les occurrences ne changent pas. Le réglage vaut pour les trois vues et l'export.
- **Format des durées** et chronique sans relevé Fin : voir [relevés](reading.md#parcours-de-saisie-manuelle).

Dans les statistiques conditionnelles, revenir sur l'onglet recalcule la dernière demande sur les relevés actuels. Si sa catégorie ou un de ses observables n'existe plus, le résultat disparaît. Sans aucune durée à répartir, le camembert affiche « Aucune donnée ».

L'outil `get_statistics` du serveur MCP suit les deux réglages de la chronique, pauses et temps entre les séances.

## Export

**Exporter** produit la vue affichée en Excel, ou en CSV quand elle tient sur une seule feuille. Pour les statistiques conditionnelles, la première ligne donne les conditions du calcul. Après les colonnes affichées à l'écran, des colonnes en nombres reprennent les durées en secondes et les pourcentages (33,333333 pour 33,3 %), à utiliser dans une formule ; une cellule sans valeur reste vide. Les diagrammes s'exportent en PNG ou JPEG depuis leur propre bouton.

## API

| Méthode | Route | Usage |
|---|---|---|
| GET | `/observations/:id/statistics/general` | Vue globale |
| GET | `/observations/:id/statistics/category/:categoryId` | Une catégorie |
| POST | `/observations/:id/statistics/conditional` | Statistiques conditionnelles |

Le paramètre `includePauses=true|false` choisit le traitement des pauses. Le paramètre `includeSessionGaps=true|false` fait de même pour le temps entre les séances. Sans eux, l'API suit les réglages de la chronique.

## Sources dans le code

- Calculs partagés : `packages/core/src/statistics/`.
- API : `api/src/core/observations/services/statistics.service.ts` et `controllers/statistics.controller.ts`.
- Interface : `front/src/pages/userspace/statistics/` et `front/src/composables/use-statistics/`.
- Contexte d'origine : [plan archivé des issues 22 et 23](archives/20250115000000-22-23-statistiques-Sylvain-Meylan.md).
