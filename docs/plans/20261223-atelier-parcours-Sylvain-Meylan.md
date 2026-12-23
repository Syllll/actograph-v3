# Atelier : une interface pensée Parcours, sans « if » dispersés

| | |
|---|---|
| Date | 23 décembre 2026 |
| Branche | `feat/atelier-parcours`, tirée de `main` (`1ec10c2`) |
| Origine | Retour de Valérie Meylan : l'interface actuelle est compliquée pour les parcours. Demande de Sylvain : une interface pensée Parcours pour créer les catégories, saisir les plages et régler le graphe, réversible, sans conditions dispersées dans le code |

Lire d'abord `AGENTS.md`, `docs/features/parcours.md`, `docs/graph.md`, `docs/protocol.md`, `docs/reading.md`.

## 1. Principe

L'Atelier est **un écran de plus**, pas un type de chronique. Une chronique qui l'utilise est une chronique en saisie manuelle ordinaire : mêmes données, même moteur, mêmes statistiques, même fichier `.jchronic`.

Trois règles, vérifiées par des tests :

1. **La préférence choisit l'écran, rien d'autre.** `observation.meta.interface` vaut `parcours` ou est absente. Elle ne change ni vocabulaire, ni valeur par défaut, ni calcul, ni rendu.
2. **Elle n'est lue que dans la navigation.** Un seul module, `front/src/composables/use-chronicle-interface/`, expose `chronicleInterface` (lecture par le normaliseur de `packages/core`) et `setChronicleInterface`. Seuls ont le droit de l'importer : `use-chronicle-navigation`, `use-chronicle-actions`, `platform/observation-session.ts`, le routeur, et les deux boutons de bascule. Un test parcourt `front/src` et échoue si un autre fichier lit `meta.interface` ou importe ce module.
3. **L'Atelier ne contient ni calcul ni format.** Les fichiers de `front/src/pages/userspace/atelier/` n'appellent que des briques partagées (composables, composants, fonctions de `packages/core`). Les briques partagées ignorent quel écran les utilise : aucune prop ni option du genre « mode atelier ». Si l'Atelier a besoin d'une variante, la brique reçoit une option générale, nommée pour ce qu'elle fait.

La préférence est réversible : un bouton « Interface complète » dans l'Atelier et un bouton « Atelier » dans le menu de la chronique l'écrivent et changent de page. Elle est posée à la création par le modèle Parcours (`buildManualChronicleMeta('parcours')`). Elle est proposée pour **toute chronique** (révision du 23 décembre) : saisie manuelle ou enregistrée en direct, mode calendrier ou chronomètre, modèle Parcours ou non. Ne restent exclues que l'absence de chronique, la lecture seule (la préférence ne peut pas être écrite) et une opération en cours. La bascule, dans un sens comme dans l'autre, n'écrit que la clé `interface` : rien d'autre ne change dans `meta` ni dans le protocole (test d'aller-retour).

## 2. Ce que fait l'écran

Route `user_atelier`. Pas de tiroir de personnalisation, pas de colonne de boutons.

- **Bandeau du haut** : nom de la chronique, « Statistiques » (lien vers la page existante), « Interface complète ».
- **Colonne de gauche = les lignes du graphe.** Chaque groupe est un bloc avec son titre, chaque catégorie une ligne alignée verticalement sur son bandeau. Sur place : ajouter une catégorie dans un groupe, ajouter un groupe, renommer, réordonner, supprimer (avec la confirmation existante). Les nouvelles catégories suivent `meta.newCategoryDefaults`, comme partout.
- **Le graphe au centre est la surface de saisie.** Clic dans une ligne vide : nouvelle plage à cette date. Clic sur une plage : modification. Les relevés restent des relevés ; tout passe par `use-range-editing` et l'écriture groupée existante.
- **Éditeur de plage ancré à la plage** (panneau flottant, pas une fenêtre modale) : intitulé en texte libre avec suggestions des intitulés de la ligne (un intitulé nouveau crée l'observable), début, fin facultative, couleur, supprimer. Un chevauchement affiche dans le même panneau l'ajustement proposé et ses choix. Boutons « Annuler » et « Valider ».
- **Ligne « Événements »** : une catégorie ponctuelle en trait vertical, créée à la demande ; un clic sur sa ligne crée un événement.
- **Réglette de temps** sous le graphe (composant existant).
- **Barre « Affichage »** : hauteur des bandeaux (petit, moyen, grand), étiquettes (oui ou non), palette, exporter l'image. « Tous les réglages » mène à l'interface complète, page Graphe.
- **État vide** : trois phrases courtes et « Partir de l'exemple ».

**Chroniques qui ne se prêtent pas à l'Atelier** (révision du 23 décembre). L'écran s'y comporte correctement sans condition sur la préférence et sans « mode » : il s'appuie sur ce que les briques exposent déjà.

- Chronique au chronomètre : l'axe, la réglette et les champs de date utilisent les formats de durée existants (`timeKind: 'duration'`, réglette en mode chronomètre).
- Chronique enregistrée en direct : l'édition au clic reste inactive (règle existante de `use-graph-plot-editing`, inchangée). L'Atelier montre le graphe, la colonne des lignes et la barre Affichage et, à la place de l'invite de saisie, une ligne discrète « Les relevés de cette chronique s'enregistrent dans la page Observation » avec un lien vers l'interface complète, page Observation.
- Catégories en traits ou en arrière-plan : la colonne suit ce que `getRowLayout()` renvoie ; une catégorie sans ligne (arrière-plan, trait vertical, masquée) apparaît dans une courte liste « Sans ligne sur le graphe » en bas de colonne.
- Protocole vide : état vide. Lecture seule : colonne et barre non modifiables.

Hors périmètre de ce plan : le mobile, l'allègement général de la saisie manuelle, toute nouvelle clé de donnée autre que `interface`.

## 3. Lots

| Lot | Contenu | Règle |
|---|---|---|
| E1 | Extraire la logique d'édition du protocole de `protocol/Index.vue` vers un composable partagé (`use-protocol-editing`) | Page Protocole inchangée à l'écran et dans ses tests |
| E2 | Séparer dans `analyse/_components/graph/` le cœur du graphe (canevas, réglette, clic, persistance de la plage) de sa barre d'outils | Page Graphe inchangée |
| E3 | Moteur : méthode publique donnant les lignes du graphe en pixels écran (catégorie, groupe, haut, hauteur) et événement émis après chaque dessin, déplacement ou zoom | Aucun changement de rendu |
| A1 | Préférence `interface` (normaliseur core, module `use-chronicle-interface`, navigation, route, création, restauration web, bascule), test de garde de la règle 2 | |
| A2 | Écran Atelier : colonne alignée, éditeur de plage ancré, barre Affichage, événements, état vide | Règle 3, test de garde sur les imports |
| A3 | Recette à l'écran (web), scénario e2e, documentation (`docs/features/atelier.md`) | |
| A4 | Étirer une plage par son bord à la souris (moteur) | Lot séparé, en dernier, désactivable |

## 4. Garde-fous

- Chaque extraction (E1, E2) est un déplacement de code : les tests existants restent verts sans être modifiés, et un test fixe le comportement avant de déplacer là où il n'y en a pas.
- Les chroniques sans `interface` ne voient aucune différence : mêmes pages, même page d'arrivée, même menu, à l'exception d'une entrée « Atelier » dans le menu des chroniques éligibles.
- La version 3.1.3 et le mobile conservent la clé sans la comprendre (le `meta` est fusionné, jamais remplacé) et ouvrent la chronique normalement.

## 5. État (23 décembre 2026, branche `feat/atelier-parcours`)

| Lot | État |
|---|---|
| E1, E2, E3, A1 | Faits (voir l'historique de la branche) ; A1 révisé : bascule pour toute chronique |
| A2 | Fait : colonne alignée (`getRowLayout`, événement `layout`), panneau de plage ancré partagé (`RangeEditPanel`), barre Affichage, événements, état vide, invite des chroniques en direct, liste « Sans ligne sur le graphe », lecture seule ; test de garde de la règle 3 (`atelier-guard.test.ts`) |
| A3 | Fait : recette web à l'écran (créer, lignes, plages, chevauchement, événements, affichage, export, réglette, zoom et déplacement, bascule aller-retour sur un parcours, l'exemple Parcours, « Faire le café » et une chronique au chronomètre en direct avec `meta` et protocole inchangés à la clé `interface` près, rechargement, fenêtre 1024 × 700) ; scénario `e2e/web/atelier.spec.cjs` ; [documentation](../features/atelier.md) |
| A4 | À faire : étirer une plage par son bord à la souris |
| Relectures (23 décembre, soir) | Faites, voir ci-dessous |

Options générales ajoutées aux briques, sans « mode atelier » : `hideCategoryLabels` (moteur, `GraphCore`), position du clic avec `plotClick`, présentation injectable de `useRangeEditing` et de `useChronicleStart`, `updateCategory` et `graphPreferences` dans `useProtocolEditing`, `label` et `icon` de `FullInterfaceButton`. Corrections faites en chemin : une frise sans observable garde son bandeau ; un moteur neuf n'est pas « prêt » tant qu'il n'est pas initialisé (passage d'un écran à graphe à un autre).

Corrections après les relectures du code et de l'écran (23 décembre, soir) :

- Code : rien n'est écrit avant l'accord (l'intitulé nouveau et la couleur, renvoyés par le panneau comme intention, sont écrits par `useRangeEditing` juste avant les relevés) ; intitulé d'une autre ligne refusé dans le formulaire, casse ignorée, retour à l'édition si l'intitulé ne peut être créé ; ni plage ni événement sur une chronique en direct ou en lecture seule (`use-plot-editing-availability`, dans les briques) ; un seul enchaînement d'édition à la fois ; clics ignorés 350 ms après un changement d'étape ; panneau fermé au démontage (la question en cours vaut abandon) ; échec d'enregistrement de la préférence notifié et rétabli ; verrous de `addCategory` et de l'ajout d'une ligne d'événements ; Monter / Descendre sur les voisines réelles ; statistiques : pauses comptées par défaut dans `calculateGeneralStatistics` et `calculateCategoryStatistics` (les trois appelants de l'API passent la valeur).
- Écran : choix Chronique / Parcours en tête du dialogue de création ; molette sur la plage de temps et « Tout afficher » qui recadre ; événements corrigés et supprimés au clic sur le trait, ligne d'événements dans la colonne ; arriver sur une page vaut choix de l'écran (Précédent du navigateur) et « Atelier » en tête du menu ; suppression d'une ligne qui compte ses plages ; noms neufs en saisie, texte sélectionné ; début reculé sans question ; années et mois seuls ; clic à côté sans perte de saisie ; chevauchement en phrases ; pas de notification des ajouts ; date d'arrêt du graphe et « Prolonger jusqu'à aujourd'hui » ; grande catégorie supprimée ou fusionnée ; intitulés retrouvés sans la casse ; fin fantôme ; textes allégés, graphe ancré en haut ; nom de la chronique sur place ; ouverture directe depuis « Mes chroniques ». Détail et options générales : [documentation](../features/atelier.md).

Points ouverts, à trancher : un clic dans une ligne déjà couverte par une plage la modifie, il n'y a pas de geste pour insérer une plage au milieu (passer par une autre date de début, ou par la vue Plages) ; à 1024 px avec le menu ouvert, la colonne de 260 px laisse peu de place au graphe.
