# Projets de comparaison

Un projet réunit des chroniques d’un même compte pour les voir ensemble ou les comparer. Il possède ses groupes, rapprochements d’observables, couleurs et réglages. Il ne modifie aucune chronique. Les données restent sur le bureau ou sur le compte web où elles ont été créées. L’accès étudiant utilise les mêmes routes et le même moteur. Le graphe et les statistiques portent les mentions habituelles de l’accès étudiant.

**ActoGraph ne présume rien.** Il ne coche, ne place, ne choisit et ne rapproche rien à la place de l’utilisateur. Il propose seulement quand on le lui demande (aide au rangement) ou sous forme de question (même période, noms différents), et chaque réponse est réversible. Tout vient d’un calcul : aucun texte ne laisse penser qu’une IA travaille.

## Parcours dans l’application

**Nouveau projet** ouvre une fenêtre en deux étapes. Une chronique peut participer à plusieurs projets. Ses relevés, son protocole et ses métadonnées restent indépendants des décisions de comparaison. Le menu d’une chronique permet aussi de l’ajouter à un projet. Le menu du projet permet de le renommer, de le décrire, de le copier ou de le supprimer.

1. **Que voulez-vous faire ?** Six choix courts, visibles d’un coup, aucun coché ni mis en avant : voir plusieurs chroniques l’une sous l’autre, sans chiffre qui les compare, ou comparer (avant et après un changement, plusieurs personnes observées, plusieurs lieux ou postes, plusieurs moments, deux observateurs de la même séance). Toucher une carte passe à l’étape 2.
2. **Les groupes.** Ils sont vides au départ (deux groupes nommés « Avant le changement » et « Après le changement » pour le premier cas, deux groupes numérotés pour les personnes, les lieux et les moments, une séance pour deux observateurs, une seule liste pour le dernier). L’utilisateur donne le nom du projet, ajoute des chroniques à chaque groupe depuis une liste à cocher avec recherche (qui dit où est déjà chaque chronique), ou les ajoute d’abord sans groupe puis les range. Toucher une chronique ouvre un menu pour la changer de groupe ou la retirer. Le glisser-déposer existe sur ordinateur en plus. Au-delà de quatre groupes, ils passent en liste compacte. **Besoin d’aide pour ranger ?** propose, sur demande seulement, de ranger d’après une partie du nom, l’heure de début, le jour de la semaine ou la date du changement : l’utilisateur dit quelles chroniques et, pour le nom, quelle partie, voit un aperçu qui ne change rien, puis l’accepte ou le refuse. Seules les chroniques cochées changent de groupe : les groupes déjà formés restent, ceux de même nom sont réunis, et un groupe vide au nom proposé par défaut disparaît. L’aide ne liste que les chroniques déjà ajoutées. S’il n’y en a pas encore, elle liste tout le compte et l’aperçu annonce combien de chroniques entreront dans le projet. Avec deux observateurs, il choisit lui-même la chronique comptée dans les statistiques. À la création, les chroniques du projet sont rangées dans l’ordre de leurs noms ; celles que l’on ajoute ensuite vont à la fin.

Un projet s’ouvre sur **Comparaison**. Le menu du projet compte quatre pages, et la barre du bas du téléphone les reprend (Accueil, Comparaison, Groupes, Stats, Observables, Menu).

Un projet « voir ensemble » (sans groupes, `ungrouped: 'none'`) ne parle pas de comparaison : ses deux premières pages s’appellent **Vue d’ensemble** (« Ensemble » dans la barre du téléphone) et **Chroniques**, et un bouton **Comparer des groupes** y ouvre la même fenêtre. Choisir une comparaison, ou revenir à la vue d’ensemble, ne perd rien. Dans la suite de ce document, « Comparaison » et « Groupes » désignent aussi ces deux pages.

- **Comparaison** : l’utilisateur choisit l’observable, puis lit une phrase chiffrée, les points de chaque groupe et une aide à la lecture (ce qui sépare ou non les valeurs, jamais un verdict). Les graphes de chaque chronique sont à côté. **Changer de comparaison** rouvre l’étape 1 sur les chroniques du projet sans perdre les rangements déjà faits ; une comparaison préparée peut aussi être supprimée (ses groupes sont perdus, pas les chroniques, et l’action s’annule). Quand le projet est sans groupes, la page montre les deux observateurs ou les graphes seuls, selon `ungrouped`. En vue d’ensemble, elle s’intitule « Vos chroniques, l’une sous l’autre », avec leur nombre et la durée d’observation totale, et laisse le reste de la place aux graphes. Une question à la fois peut apparaître en haut : même période, noms différents, chroniques sans groupe. Les chroniques sans groupe sont signalées et ne comptent pas.
- **Groupes** : les mêmes groupes qu’à l’étape 2. Chaque geste s’enregistre. Les chroniques ajoutées plus tard au projet arrivent sans groupe. C’est là que l’on change une chronique de groupe, et que l’on déclare une même séance sans heure réelle (chronomètre, vidéo), que l’application ne peut pas reconnaître. En vue d’ensemble, la page s’appelle **Chroniques**, liste les chroniques dans l’ordre du projet et propose **Changer l’ordre**.
- **Statistiques** : voir [ci-dessous](#statistiques-du-projet).
- **Observables** (le protocole du projet) : les observables qui portent le même nom sont comptés ensemble. Si les noms diffèrent, l’utilisateur décide : une question à la fois pour ceux qui n’existent que dans une partie des chroniques (« Oui, sous le nom… » ou « Non, rien d’équivalent »), un menu par observable pour rapprocher, séparer des homonymes ou les réunir de nouveau, et un bouton **Annuler** reste visible à côté de chaque rapprochement. Les catégories passent en premier : voir [ci-dessous](#catégories-et-observables-à-réunir). Les catégories sont dites continues (elles durent) ou ponctuelles (un instant). Rien n’est rapproché sans réponse. La pastille du menu compte les questions restantes.

Les anciennes adresses `project/chronicles` et `project/graph` mènent à Groupes et à Comparaison.

Depuis une chronique ouverte dans un projet, la barre de retour porte le nom du projet et deux flèches, sans compteur. Le retour ramène à la page du projet d’où l’on est parti (Comparaison, Statistiques ou Observables ; Groupes pour une chronique ouverte depuis les groupes). Sans origine connue, le retour associe les pages : Protocole à Observables, Observation à Groupes, Graphe et Atelier à Comparaison, Statistiques à Statistiques (en vue d’ensemble, les pages Chroniques et Vue d’ensemble tiennent la place de Groupes et de Comparaison). Les flèches gardent la page de la chronique si le menu de la suivante la propose.

Sur petit écran web, la navigation se trouve en bas. Le bureau et le web utilisent le même [service du frontend](../../front/src/services/projects/index.service.ts). Les essais sont dans les fichiers `projects.test.ts` du core, `projects.spec.ts` et `projects-import.spec.ts` de l’API, `projets.spec.cjs` du web. Les [mesures](#mesures) restent facultatives et hors CI.

### Catégories et observables à réunir

Un renommage dans une chronique ne change pas ce qui est compté ensemble : un choix de l’utilisateur suit l’élément du protocole, pas son nom. À chaque ouverture, le projet relit donc les noms et pose une question (`protocol.matches`), avant celles sur les observables isolés :

- **Même nom** (`same`) : des catégories, ou des observables d’une même catégorie, s’appellent maintenant pareil. « Ces 3 catégories s’appellent maintenant « Évènements ». Faut-il les compter ensemble ? »
- **Noms proches** (`similar`), pour les catégories seulement : les noms ne diffèrent que par la casse, les accents, la ponctuation ou un pluriel, ou bien les deux catégories ont au moins deux observables en commun (un seul suffit si l’une n’en a pas d’autre). L’utilisateur choisit le nom à garder.

Rien n’est réuni sans réponse. Une réponse « séparément » n’est jamais remise en question par ActoGraph, même après un autre renommage : seul l’utilisateur la change, dans le menu de la ligne. Deux catégories d’une même chronique ne font jamais l’objet d’une question.

**Réunir avec une autre catégorie…**, sur chaque catégorie, ouvre une fenêtre qui en réunit plusieurs d’un coup, avec le choix du nom. Les catégories impossibles à réunir y figurent avec la raison : l’une est continue et l’autre ponctuelle, ou une même chronique contient les deux.

Retirer une chronique du projet efface son groupe et les rapprochements de ses noms : la confirmation le dit s’il y en a. Si la chronique retirée donnait son nom à un rapprochement, les autres restent ensemble sous le nom de la suivante.

### Statistiques du projet

Cinq onglets : vue globale, par catégorie, transitions, statistiques conditionnelles, entre observateurs. **Comparer selon** choisit la comparaison parmi celles du projet, ou **Toutes les chroniques, sans groupes** (qui garde `ungrouped`, `none` à défaut). Ce choix est celui de tout le projet : la page Comparaison le reprend. **Préparer une autre comparaison…** en est la dernière ligne (**Comparer des groupes** en vue d’ensemble).

- **Vue globale** : le tableau général, puis les observables présents dans un seul groupe.
- **Par catégorie** : **Toutes les catégories** au départ, un titre par catégorie, ou une seule. La durée (part du temps observé, durée moyenne à côté, durée de chaque chronique sur son point) et le nombre d’occurrences par heure sont dans deux cadres séparés. Une bascule **Ordre du protocole** / **Plus grand écart d’abord** classe les observables et les catégories ; les ponctuelles suivent les continues, car des points de pourcentage et des fois par heure ne se classent pas ensemble.
- **Transitions** : l’état initial d’abord (un ou plusieurs états, comptés alors comme un seul), puis la répartition des états qui le suivent, puis le détail d’un passage : fréquence par heure, temps avant le retour (délai réglable de 1 à 60 minutes, ou sans limite ; 5 minutes au départ), plus longue période continue dans l’état initial. ActoGraph ne dit pas si un passage est une interruption.
- **Statistiques conditionnelles** : les étapes de l’onglet du même nom d’une chronique. 1. la catégorie à étudier, continue ou ponctuelle ; 2. des conditions On ou Off sur les observables des autres catégories continues, reliées par ET ou OU. Le résultat suit chaque changement : temps où les conditions sont remplies, part de ce temps et durée de chaque observable, occurrences par heure de ce temps avec leur nombre moyen.
- **Entre observateurs** : quand aucune séance n’a de second observateur, l’onglet le dit et un bouton ouvre la fenêtre qui permet de déclarer une même séance.

Règles communes :

- Rien n’est choisi à la place de l’utilisateur : les catégories, états et conditions restent à choisir, sauf quand il n’y a qu’un seul choix possible.
- Les catégories sont des boutons jusqu’à six, une liste au-delà. Au-dessus des barres : la légende (barre : moyenne des chroniques ; point : une chronique) et une échelle graduée de zéro au point le plus haut.
- Avec plus de six groupes, les barres passent en lignes courtes, et avec plus de quatre le tableau général met un groupe par ligne. Les noms longs se coupent avec le nom entier en infobulle.
- Les chroniques exclues (sans groupe, seconds observateurs, non terminées, vides, Parcours) sont nommées en haut de page avec leur raison et un moyen d’agir. Si des chroniques de la même période n’ont pas reçu de réponse, un avertissement le dit : elles comptent toutes en attendant.
- L’export Excel a trois feuilles aux noms courts (31 caractères au plus : observables comparables, observables d’un seul groupe, chroniques). Le CSV les met à la suite. Les chroniques exclues sont listées sous chaque tableau avec leur raison.

## Contrat HTTP

Préfixer par `/api` derrière le frontal web. Envoyer le JWT habituel et le secret de session sur le bureau. Corps et réponses JSON sauf l’envoi multipart. Les identifiants de base sont des entiers positifs. Ne jamais envoyer de propriétaire. Le [contrôleur](../../api/src/core/projects/projects.controller.ts) s’appuie sur le [service](../../api/src/core/projects/projects.service.ts).

| Méthode et chemin | Corps | Succès |
|---|---|---|
| GET /projects | aucun | 200 `Summary[]`, plus récemment modifiés en premier |
| GET /projects/observation/:id | aucun, id de chronique | 200 `Summary[]`, pour la confirmation de suppression |
| POST /projects/preview | `{observationIds:number[]}` | 201 `{sources:ProjectSource[],duplicates:Duplicate[]}` |
| POST /projects | `ProjectEdit` avec `name` | 201 `Project` |
| GET /projects/:id | aucun | 200 `{project:Project,sources:ProjectSource[],unreadable:number[]}` |
| PATCH /projects/:id | `{revision:string,edit:ProjectEdit}` | 200 `Project` |
| POST /projects/:id/copy | `{revision:string,name:string}` | 201 `Project` |
| DELETE /projects/:id | `{revision:string}` | 200 `{id:number}` |
| GET /projects/:id/analysis | aucun | 200 `{project:Project,chronicles:ProjectChronicle[],duplicates:Duplicate[],unreadable:number[]}` |
| GET /projects/:id/export | aucun | 200 pièce jointe JSON `ProjectFile` |
| POST /projects/import | `multipart/form-data`, unique champ fichier `file`, suffixe `.jproject` | 201 `Project` plus `chroniclesCreated:number` |

`unreadable` liste les chroniques dont le protocole enregistré est illisible. Le projet les traite comme des chroniques sans protocole, les signale et permet de les retirer. L’export est refusé tant qu’elles y figurent. Sur le web, un seul import de projet s’exécute à la fois pour tout le serveur : le suivant reçoit 429 `PROJECT_IMPORT_BUSY` avant même l’envoi du fichier. Le fichier est lu dans un fil à part à la mémoire plafonnée, jamais dans le processus principal. Le bureau garde la lecture sur place.

La liste donne déjà toutes les appartenances par `observationIds`, seconds codages compris, et leur nombre par `secondCodings`. Pour prévisualiser un ajout, envoyer les membres actuels et les candidats ensemble. Comparer les protocoles avec `projectOverlap(candidate,others)` qui donne `{same,common:string[]}` (noms des catégories avec un observable en commun, plus `extra` pour les noms propres au candidat, `missing` pour ceux qui lui manquent et `differences` leur total). Un tableau `common` vide laisse les graphes visibles. La sélection signale les paires de `duplicates` concernant un candidat. Cette détection est indicative. Elle cherche tous les relevés d’une séance dans une chronique plus longue, par noms et instants, relatifs au premier événement pour les chronomètres, puis les chroniques datées enregistrées en même temps pendant au moins la moitié de la plus courte (le temps entre deux séances ne compte pas). L’ajout reste possible. `kind` distingue les mêmes relevés (`same`), une chronique contenue dans une autre (`inside`), une séance en commun (`partial`) et la même période avec d’autres relevés (`overlap`). `projectDuplicateGroups` réunit les paires en ensembles `{ids,readings:'same'|'some'|'different'}`, une question par ensemble. L’analyse exclut les seconds codages et les chroniques déjà déclarées différentes.

`projectMessages[lang]` fournit les messages métier en français et en anglais. `PROJECT_CRITERIA` fournit les suggestions de noms sans créer de critères. `PROJECT_DUPLICATE`, `PROJECT_SMALL_SAMPLE` et `PROJECT_OWN` fournissent les avertissements de double comptage, de petit effectif et de profil propre.

### Même période : que montrent ces chroniques ?

Deux chroniques de la même période peuvent être une séance notée par deux observateurs, deux situations simultanées ou une copie en trop. ActoGraph ne le devine pas : il pose la question, et toutes comptent tant que l’utilisateur n’a pas répondu.

| Réponse | Modification | Effet |
| --- | --- | --- |
| La même séance | `session:{reference,others}` | Seule la référence compte. Les autres restent dans le graphe, sous leur référence, et servent à l’accord. Les moyennes ne mélangent jamais les relevés de plusieurs observateurs. |
| Des situations différentes | `separate:[ids]` | Toutes comptent. La question ne revient pas pour ces chroniques. |
| Une copie en trop | `remove:[ids]` | La chronique quitte le projet et reste dans « Mes chroniques ». |

- **Présentation.** Les chroniques aux mêmes relevés sont réunies en un bloc, avec une phrase qui le dit ; les autres suivent, avec la chronique dont elles partagent les heures. À deux chroniques, la question est « De quoi s’agit-il ? ». À trois ou plus, une seule réponse vaut rarement pour toutes : l’utilisateur choisit une réponse, coche les chroniques concernées, puis répond autrement pour les autres. Rien n’est coché d’avance. Les copies viennent en premier, car les retirer simplifie la suite.
- **L’effet se lit avant le clic** : ce qui quitte le projet, ce qui compte dans les statistiques, ce qui reste à dire. Le bouton nomme l’action (« Retirer 2 chroniques du projet »). Si les relevés d’une chronique à retirer ne se trouvent pas en entier dans celles qui restent, l’écran prévient.
- **Après la réponse**, « C’est noté » rappelle ce qui a été fait, avec **Annuler**, tant que le projet n’a pas changé depuis. La fenêtre ouverte depuis les autres pages reste ouverte pour cela. L’annulation est une modification ordinaire : elle rend les chroniques retirées à leur place, leurs groupes, leurs séances et les différences déjà déclarées (`undoAnswer`, dans `same-time.ts`). Limite : si des homonymes avaient été séparés à la main dans une chronique retirée puis rendue, il faut les séparer de nouveau.
- La réponse se change dans **Groupes**. C’est aussi là que l’on déclare une même séance sans heure réelle (chronomètre, vidéo), que l’application ne peut pas reconnaître.
- `session` accepte plus de deux observateurs. Désigner une autre référence y amène tous les codages de la séance, qui garde sa place dans la comparaison : la nouvelle référence reprend les groupes de la précédente. Ce qui a été déclaré différent d’un codage l’est de toute la séance.
- Si la référence est retirée du projet, le premier autre codage prend sa place, avec ses valeurs. Si elle est seulement à la corbeille, il la remplace le temps de son absence. Si la séance est modifiée entre-temps, la remplaçante reste la référence et l’ancienne revient comme un codage de plus : une séance n’est jamais comptée deux fois.
- `separate` est conservé dans le projet, sa copie et son fichier. Le champ est absent des projets qui n’en ont pas, dont tous les projets antérieurs.
- `row.shift` donne le retard d’un codage sur sa référence quand leurs enregistrements se chevauchent en heure réelle. Sinon (chronomètre, vidéo codée un autre jour), il vaut 0 et les deux partent du même point. Le graphe l’applique avec **À partir de zéro**.

### Graphe du projet

**Une chronique garde dans un projet l’apparence de son propre graphe** : traits, frises, arrière-plans, traits verticaux, motifs, couleurs, épaisseurs, étiquettes, hauteurs, groupes, catégories masquées et annotations. Deux chroniques aux affichages différents gardent chacune le leur. Seuls l’échelle de temps et l’alignement de l’axe vertical sont communs, pour que les chroniques se comparent. Le graphe d’une chronique n’est donc jamais redessiné autrement : c’est le même moteur qui le produit.

Ce que l’utilisateur choisit dans le graphe du projet s’applique à toutes ses chroniques, sans modifier leurs graphes : couleur d’un observable (`colors`), mode d’une catégorie continue, hauteur des frises (`friezeHeight`), catégorie masquée. **Revenir à l’affichage des chroniques** efface ces choix.

**Revenir à l’affichage des chroniques** efface aussi la hauteur choisie pour le projet. L’ordre des chroniques reste.

#### Hauteur, ordre et place à l’écran

La barre des graphes du projet, dans tous les projets, tient sur une rangée : **Affichage**, **Exporter**, **Agrandir**. **Affichage** (`GraphOptions.vue`) réunit tous les réglages : début des chroniques, hauteur, zoom, ordre, repli des chroniques, puis **Couleurs et catégories**, replié. Le graphe d’une chronique, dans sa propre page, n’en dépend pas.

- **Hauteur** : une réglette de 30 à 100 %, par pas de 5, **Tout voir à l’écran** et **Hauteur d’origine**. La valeur est enregistrée dans le projet (`display.scale`), passe dans sa copie et son fichier. À 100 %, valeur par défaut, chaque chronique a la hauteur de son propre graphe. Plus bas, lignes, frises et écarts se réduisent dans la même proportion ; les noms de l’axe vertical rapetissent (7 px au moins), les bulles d’annotation gardent leur taille. Sous 60 %, les noms des chroniques et les écarts entre elles prennent aussi moins de place. **Tout voir à l’écran** cherche la plus grande valeur qui fait tenir les chroniques affichées ; si 30 % ne suffit pas, il met 30 % et le dit. Rien n’est réduit sans ce geste.
- **Ordre des chroniques** (dès deux chroniques comptées) : une fenêtre avec **Monter**, **Descendre**, **Trier par nom**, **Trier par date de début** (les chroniques sans heure réelle vont à la fin) et **Enregistrer l’ordre**. Rien ne change avant l’enregistrement. L’ordre est celui des membres du projet : les graphes (dans chaque groupe s’il y en a), la page Chroniques d’une vue d’ensemble, l’image exportée et le fichier le suivent. Un second observateur reste juste après sa chronique de référence.
- **Agrandir** : les graphes prennent toute la fenêtre de l’application. **Réduire** ou Échap revient à la page. Rien n’est enregistré.

**Quand les chroniques n’ont pas le même protocole**, c’est la première chronique du projet qui les possède qui donne aux observables leur ordre dans les statistiques, l’orthographe affichée et la couleur commune. Changer l’ordre des chroniques peut donc changer ces trois choses. Les chroniques elles-mêmes et le tracé de chacune ne changent pas.

Quand un même observable n’a pas la même couleur dans toutes les chroniques, une note le signale : ActoGraph garde les couleurs de chaque chronique. **Choisir une couleur commune** ouvre la fenêtre **Couleurs communes** ; la croix masque la note jusqu’à la fermeture du projet. Le menu **Affichage** ouvre la même fenêtre et marque les observables concernés.

La fenêtre (`ColorsDialog.vue`) ne montre que les observables dont la couleur diffère, avec chaque couleur en usage et le nombre de chroniques qui l’emploient. L’utilisateur garde les couleurs différentes (choix de départ), en prend une ou en choisit une autre. Une liste règle tous les observables d’un coup : la couleur la plus fréquente, ou celles d’une chronique. Si deux observables d’une même catégorie reçoivent la même couleur, la fenêtre le signale sans l’interdire. Rien ne change avant **Appliquer**, qui écrit `display.colors`, et **Remettre les couleurs de chaque chronique** revient en arrière.

**Axe du temps** : un seul, sous les graphes. Les repères s’écrivent `00:05`, avec les secondes puis les millisecondes quand la plage est courte. La mention à droite donne la base et l’unité : « temps écoulé (hh:mn) » ou « heure de la journée (hh:mn) ».

L’export en image (SVG ou PNG, bouton **Exporter**) suit la hauteur et l’ordre choisis. Les groupes y ont un bandeau de titre ; un projet sans groupes n’en a pas.

- `projectImposedMode` dit si un mode a été choisi. Jusqu’à la version 3.4.3, `mode:'frieze'` était enregistré sans choix de l’utilisateur : seul, il vaut « comme dans la chronique ». Un choix s’écrit avec `imposed:true`. Un ancien `mode:'normal'` reste un choix.
- `visible:true` garde une catégorie masquée dans les chroniques qui la masquent, sauf si toutes la masquent.
- Le graphe s’appuie sur `HostRow` et `measureHostRow` de `@actograph/graph` : le moteur du graphe, sans canevas, rend le SVG d’une chronique entre deux abscisses et sur une plage de temps données. `host-row.test.ts` vérifie que les formes et les noms sont ceux du graphe de la chronique. Les relevés sont lus quand la chronique arrive à l’écran.
- La légende montre plusieurs couleurs pour un observable quand les chroniques n’ont pas la même. Les statistiques gardent une seule couleur par observable, distincte des autres de sa catégorie.

### Modèle et modifications

Les types publics viennent de [@actograph/core](../../packages/core/src/projects/index.ts). Les types suivants détaillent la représentation JSON. `Record` désigne un objet dont les clés sont les identifiants indiqués.

Dans l’interface, une **comparaison** est un critère du modèle et ses valeurs sont des **groupes** : le mot « critère » n’y apparaît plus. Les comparaisons préparées par l’assistant de création ont pour identifiant `avant`, `gens`, `lieux` ou `moment` ; `groupBy` vaut l’une d’elles, ou `null` pour « toutes ensemble ». Dans ce cas `ungrouped` (`duo` ou `none`) dit ce que l’utilisateur veut voir sans groupes : les deux observateurs d’une même séance, ou les graphes l’un sous l’autre. Il est choisi par l’utilisateur (création, suppression d’une comparaison, « Toutes les chroniques, sans groupes ») et enregistré. Absent des projets antérieurs, il est déduit sans rien enregistrer : `duo` si au moins un tiers des séances sont doublées, sinon `none`. Un fichier `.jproject` ne le contient que s’il diffère de cette règle, pour rester lisible par les versions antérieures. Un autre identifiant, celui d’un projet antérieur, se lit comme les personnes observées. Les projets existants s’ouvrent sans migration, sur Comparaison (ou Vue d’ensemble), avec leur regroupement actuel. Changer de comparaison ajoute un critère et garde les autres.

```ts
type Summary = { id:number, name:string, description:string, updatedAt:string, observationIds:number[], secondCodings:number }
type Duplicate = { sourceId:number, mergedId:number, kind:'same'|'inside'|'partial'|'overlap' }
type Label = { id:string, name:string }
type Criterion = Label & { values:Label[] }
type Settings = { includePauses:boolean, includeSessionGaps:boolean }
type Display = {
  base:'start'|'clock', height:number, // ancienne hauteur commune, conservée sans effet
  friezeHeight?:number, // 12 à 80, absent : celle de chaque chronique
  scale?:number, // hauteur des graphes en pour cent, entier de 30 à 100, absent : 100
  colors:Record<string,string>,
  categories:Record<string,{visible:boolean,mode:'normal'|'frieze',imposed?:true}>
}
type Member = {
  observationId:number, values:Record<string,string>, secondOf:number|null,
  bindings:[itemId:string,key:string][],
  dormant?:[itemId:string,key:string][] // serveur seulement
}
type ProjectData = {
  name:string, description:string, members:Member[],
  criteria:Criterion[], groupBy:string|null, ungrouped?:'duo'|'none', links:Record<string,string>,
  settings:Settings, display:Display, nextKey:number,
  separate?:number[][] // chroniques déclarées différentes
}
type Project = ProjectData & { id:number, revision:string, updatedAt:string }
type ProjectEdit = {
  name?:string, description?:string, add?:number[], remove?:number[],
  criteria?:Criterion[], groupBy?:string|null, ungrouped?:'duo'|'none', settings?:Settings, display?:Display,
  assignments?:{observationId:number,values?:Record<string,string>,secondOf?:number|null}[],
  session?:{reference:number,others:number[]}, separate?:number[], separated?:number[][],
  order?:number[],
  link?:{from:string,to:string|null},
  split?:{key:string,observationIds:number[]}
}
```

- `updatedAt` est une date ISO UTC. `revision` est opaque et obligatoire pour modifier, supprimer ou copier. L’écran adopte la réponse du serveur. Sur 409, il recharge le projet et propose de réappliquer la modification en signalant le risque de remplacer les mêmes champs. Une révision change aussi après retrait en corbeille, restauration, renommage ou modification d’un protocole. Les relevés se rechargent à l’ouverture.
- `emptyProject(name)` donne un projet vide, description vide, aucune comparaison, pauses et intervalles comptés (réglage modifiable dans Statistiques), départ à zéro, hauteur 28 px, aucun remplacement de couleur ou de mode. Nom et libellés de 1 à 256 caractères, description de 0 à 10 000. Hauteur entière de 12 à 60, couleurs `#RRGGBB` par clé d’observable, visibilité et mode par clé de catégorie. Le graphe trace les ponctuels comme des points. Sans choix enregistré, il s’ouvre sur la première catégorie continue et les ponctuelles.
- Un champ omis reste inchangé. Chaque tableau de critères, objet de réglages ou objet d’affichage fourni remplace le précédent. Jusqu’à 100 critères et 500 valeurs par critère. Identifiants locaux stables choisis par le client (par exemple UUID), 1 à 80 lettres ASCII, chiffres, tirets ou soulignés, hors propriétés du prototype. Noms uniques dans chaque liste selon `projectName`. Changer le nom garde l’identifiant. Retirer un critère ou une valeur retire ses affectations. Le critère supprimé cesse de grouper.
- `order` donne tous les membres du projet, chacun une fois, tels qu’ils sont après `add` et `remove`, sinon `PROJECT_INVALID`. Sans `order`, les membres gardent leur place et les ajouts vont à la fin. L’ordre ne touche ni aux groupes, ni aux séances, ni aux liaisons. Il n’impose pas qu’un second codage suive sa référence : l’application l’envoie ainsi.
- `separated` remplace toutes les différences déclarées (`separate` du projet), tableau vide pour n’en garder aucune. Il sert à annuler une réponse sur la même période. `separate` en ajoute une.
- `display.scale` à 100 est enregistré sans le champ. `projectGraphScale(display)` donne la valeur effective, et `PROJECT_GRAPH_SCALE_MIN` le minimum.
- `assignments` ne touche que les membres cités, une entrée par membre. `values` remplace toutes ses valeurs, une clé par critère et pour contenu l’identifiant de valeur. Omettre une clé pour la retirer. `secondOf` désigne une autre chronique principale du projet, ou `null` pour redevenir principale. Plusieurs seconds codages par référence sont possibles. Ni chaîne ni cycle. Pour l’écran, préférer `session` et `separate`, qui gardent la séance cohérente.
- `add` et `remove` prennent des identifiants distincts. Limites de 300 membres, 8 Mio pour une modification et pour l’état du projet. Si une restauration sur le bureau fait dépasser 300, le projet reste consultable et modifiable. Le ramener à 300 pour exporter ou ajouter des membres, ajouts compris. Les Parcours sont refusés à l’ajout. Une conversion ultérieure garde la ligne hors calcul. La copie du projet conserve les membres visibles, leur ordre et leurs réglages. Copier ou fusionner des chroniques n’ajoute aucun lien. Supprimer le projet conserve les chroniques.
- Les erreurs métier utilisent `message` avec les clés de `projectMessages.fr` ou `.en` du core. 400 `PROJECT_INVALID`, `PROJECT_PARCOURS`, `PROJECT_FILE_INVALID`, `PROJECT_TOO_MANY_READINGS` (web seulement) ou `PROJECT_EXPORT_CHRONICLE` (la réponse porte alors `chronicle`, le nom de la chronique en cause ; `projectErrorMessage(erreur, langue)` remplit le message), 429 `PROJECT_IMPORT_BUSY` (web), 404 `PROJECT_NOT_FOUND` (même réponse hors compte), 409 `PROJECT_CONFLICT`, 413 `PROJECT_TOO_LARGE` (25 Mio sur le web, 100 Mio sur le bureau, `projectFileMaxBytes(web)`). Les gardes, le lecteur multipart ou le proxy peuvent refuser avant le contrôleur. Traduire aussi un 413 sans clé. Le quota renvoie 403 `{statusCode:403,code:"OBSERVATION_QUOTA_EXCEEDED",message:"Observation quota exceeded",limit:number}`.

Exemple de création, avec des identifiants de chroniques déjà disponibles dans le compte.

```json
{
  "name": "Accueil",
  "add": [12, 21, 22],
  "criteria": [{"id":"m","name":"Moment","values":[{"id":"a","name":"Avant"},{"id":"b","name":"Après"}]}],
  "groupBy": "m",
  "assignments": [
    {"observationId":12,"values":{"m":"a"}},
    {"observationId":21,"values":{"m":"b"}},
    {"observationId":22,"secondOf":21}
  ]
}
```

### Protocole et clés

`reconcileProject(project,sources)` renvoie `{data,nodes,categories,extras,pending,matches}`. Les `chronicles` d’analyse sont aussi des `sources`. `editProject(project,sources,edit)` applique le même contrat localement sans mutation et rend un nouveau `ProjectData`. Passer les sources des membres conservés et ajoutés. Sauvegarder l’édition avec la révision du serveur. Le serveur attribue les clés, les liaisons et le compteur `nextKey`. Ne pas envoyer ces trois champs dans une édition.

- Chaque nœud contient `{key,name,kind,category,sources:[{observationId,itemId,name}],link?,color?}`. Nature `continuous` ou `discrete`. `category` vaut null pour les catégories, sinon la clé de la catégorie effective. `categories` donne les catégories après rapprochement avec `ids:number[]` et `codes` (nœuds effectifs avec leurs `ids`). Les identifiants de présence excluent les seconds codages. Utiliser les couleurs de `codes`. Les préférences du projet priment, puis la couleur choisie dans une chronique si elle se distingue assez de celles déjà prises dans la catégorie, enfin la couleur la plus éloignée dans la palette partagée, avec une teinte par catégorie. Les ponctuels sans couleur choisie sont noirs.
- Les nœuds sont créés en parcourant les membres dans l’ordre du projet : le premier qui les possède donne leur rang, le nom affiché et la couleur choisie.
- L’association initiale suit le nom (NFC, casse ignorée, espaces resserrés, accents conservés), la nature et la catégorie. La liaison persistée est le couple de la chronique et du `IProtocolItem.id`. Les noms actuels restent accessibles après renommage. Deux observables d’une même chronique n’ont jamais la même clé de départ : si un nom est repris, le second reçoit une nouvelle clé et redevient à décider. Un élément disparu quitte le calcul, mais son association attend dans `dormant` et revient avec lui, par exemple après l’annulation d’une suppression ou d’une conversion en Parcours. Un nouvel élément est confronté aux protocoles présents.
- `extras` inclut les observables partiels et rapprochés. `matches` donne les questions sur les noms `{id,kind:'same'|'similar',category,nodes}`, la ligne présente dans le plus de chroniques en premier ; `category` vaut null pour des catégories. `projectCategoryObstacle(protocol,a,b)` dit pourquoi deux catégories ne peuvent pas être réunies, `projectRemovalLoss(protocol,observationId)` ce que le retrait d’une chronique efface. `pending` ne garde que ceux qui attendent une décision, ne sont pas déjà dans une question `same` et existent dans la moitié au plus des chroniques ayant la catégorie. Les autres se rapprochent depuis leur menu. Les catégories se rapprochent depuis leur menu. `link:{from,to}` prend des clés de nœud. `to:"apart"` garde à part, `null` efface la décision, une clé cible compte avec elle. `link` accepte aussi une liste, appliquée dans l’ordre, en entier ou pas du tout. `undoProjectLinks(before,after,chronicles)` donne la liste qui annule une réponse. Plusieurs codes peuvent viser la même cible. Les liens entrants suivent une cible déplacée. Refus des cycles, des natures différentes, des observables de catégories différentes et de deux catégories déjà présentes dans la même chronique. Si un protocole ajouté ou modifié réunit les deux catégories d’un rapprochement existant, une clé distincte préserve la seconde série de la chronique.
- `split:{key,observationIds}` sépare un sous-ensemble strict de la même association et crée une nouvelle clé à part. Pour l’annuler, rapprocher la nouvelle clé de la précédente. Envoyer soit un rapprochement soit une séparation par édition.

## Analyse locale

```ts
type ProjectSource = {id:number,name:string,parcours:boolean,items:IProtocolItem[]}
type ProjectChronicle = ProjectSource & {
  status:'ready'|'unfinished'|'empty'|'parcours',
  startMs:number|null, timeZone:string|null, elapsed:number, totalReadings:number,
  pauses:[number,number][], gaps:[number,number][],
  itemIds:string[], periods:[index:number,start:number,end:number,session:number][]
}
```

`items` est la projection du protocole (id, type, nom, action de catégorie, enfants avec éventuels rôle de fin et couleur). Elle ne permet pas de réenregistrer le protocole. Aucune annotation, description ou vidéo n’est envoyée par l’analyse. `prepareProjectChronicle(observation,readings)` prépare les données à partir de dates JS et du protocole dans `observation.items`. L’API le fait déjà.

Temps en **millisecondes**. `startMs` est absolu, toutes les bornes et durées sont relatives au départ. `itemIds[index]` identifie le code brut de chaque période. Pour un point, début et fin coïncident. Pour limiter la mémoire, l’API compte les relevés avant de les charger par lots. La prévisualisation, l’analyse, l’export et MCP acceptent jusqu’à 100 000 relevés par chronique et, en tout, 2 000 000 sur le bureau et 300 000 sur le web (`PROJECT_WEB_MAX_READINGS`, sinon 400 `PROJECT_TOO_MANY_READINGS`). Un calcul de projet à la fois par compte, sans verrouiller les chroniques pendant la lecture. Les périodes suivent l’ordre des catégories, puis l’ordre chronologique dans chacune. Une Fin coupe les états, même si la séance suivante commence au même instant. Aucun état de fin explicite n’est compté. Le filtre, les bornes, les pauses, les séances et le parcours des états sont partagés avec les [statistiques individuelles](../statistics.md). Les [pauses](../pauses.md) exclues raccourcissent les états sans supprimer d’occurrences. Exclure les intervalles entre séances réduit seulement la durée de référence.

`projectClock(chronicle,elapsedMs)` donne la position civile depuis minuit du premier jour dans son fuseau IANA (`""` pour le fuseau local si absent). Elle peut dépasser 86 400 000. Les bornes se calculent séparément lors d’un changement d’heure. Pour un chronomètre ou une vidéo, `timeZone` et la position valent `null`. Les calculs gardent les temps écoulés.

```ts
const {project,chronicles} = response
const prepared = projectRows(project, chronicles)
const view = compareProject(prepared, project.groupBy)
const all = compareProject(prepared, null)
const local = editProject(project, chronicles, {link:{from,to}})
const changed = analyzeProject(local, chronicles)
```

- `analyzeProject` compose les deux premières fonctions. Vue conserve les périodes hors de la réactivité profonde. Un changement de critère réutilise `prepared`. Une modification de protocole du projet ou des pauses reconstruit les lignes localement. `view.collapse` conseille de replier les groupes au-delà de vingt lignes. Le graphe à l’écran ne dessine que les lignes visibles. Mesure reproductible hors rendu et réseau avec `node scripts/benchmark-projects.cjs` après compilation du core.
- `rows` contient chaque membre, sa `source`, sa durée de référence `duration`, ses `codes` effectifs indexés comme `itemIds`, ses `segments[categoryKey]` de forme `{code,start,end,session}` et ses `metrics[code]`. Les segments continus contigus de même code sont réunis. Les occurrences restent celles des relevés, sauf quand un codage plus fin est compté avec un observable plus large : des relevés contigus du même code issus d’observables d’origine différents forment une seule période et un seul compte. Le même observable relevé deux fois compte deux fois, comme dans la chronique. `metrics` contient `onDuration,onCount,onPercentage,perHour`. Pourcentages sur 100. Le moteur individuel renvoie 0 pour les pourcentages sans durée et les ponctuels. Les comparaisons et les exports les omettent ou renvoient null.
- Les statuts `empty` (aucun relevé de données hors commentaires), `unfinished` (dernière séance sans Fin, y compris saisie manuelle), `parcours`, `second` et `unset` sont exclus des moyennes. Les membres de `unset` n’ont pas de groupe : ils sont signalés dans Comparaison, Groupes et Statistiques. Les `groups` sont des `{key,name,items}` de lignes `ready`. Sans critère, la clé et le nom du groupe unique valent null.
- `lines` donne `{category,code,rates,shares,durations,own,gap}`. Chaque ligne de taux ou de parts contient par groupe `{key,size,n,values:[{observationId,value}],mean}`. `size` compte le groupe, `n` les protocoles éligibles. Un code absent ne crée aucun point. Un code prévu jamais relevé vaut zéro. Une durée de référence nulle ne donne aucun taux. Les moyennes ignorent les valeurs nulles et donnent le même poids à chaque chronique. `gap` est l’amplitude des moyennes en points ou null faute de deux moyennes.
- `shared` et `own` séparent les profils communs et ceux d’un seul groupe quand on en compare plusieurs. `profiles` réunit les lignes propres par groupe et catégorie (`{key,bands:[{category,parts:[{code,mean,observationIds,pending}]}]}`). La moyenne est une part pour les états et un nombre par heure pour les ponctuels. Un avertissement rappelle que ce temps a pu être noté sous un autre observable. `smallSample` signale un groupe de moins de six chroniques. Pas de test statistique. `general` donne par groupe `key,count,totalDuration,meanDuration,totalReadings,readingsPerHour,eventsPerHour` (taux par catégorie ponctuelle). Si les catégories diffèrent, `uneven` vaut vrai et le taux global des relevés vaut null.
- `projectInterruptions(view,categoryKey,cutBy,trackedKeys,within=300000)` étudie le début de l’état `cutBy` immédiatement après un état suivi (onglet Transitions). `details` donne les passages, le retour à l’un des états suivis (plusieurs états initiaux comptent pour un seul) dans le délai `within`, en millisecondes de temps compté, bornes incluses (quand les pauses sont exclues, elles n’usent pas ce délai ; `Infinity` : sans limite), la médiane des reprises et la plus longue séquence suivie, qui vaut 0 quand l’activité est prévue et jamais relevée. `rate,back,longest` donnent les lignes par groupe, `lost` le nombre sans reprise. Dans chaque interruption de `cuts`, `origin` indique le dernier code ponctuel relevé dans les dix secondes avant ou après le début, dans la même séance, ou null. Aucune reprise au travers d’une Fin ou d’une lacune.
- `projectAfter(view,categoryKey,after)` prend un code, ou plusieurs comptés comme un seul état, et renvoie par code suivant les effectifs `hits,total`, la moyenne des proportions individuelles `mean` et la proportion sur l’ensemble des transitions `pooled`, entre 0 et 1. Sans transition, la proportion vaut null.
- `projectConditions(view,targetCategory,conditions,operator)` prend jusqu’à 20 conditions `{code,on}` sur des catégories continues autres que la cible, et `'and'` ou `'or'`. Il rend `{n,spans,spanShares,lines:[{code,shares,durations,counts,rates}]}` : chroniques où les conditions sont remplies, durée et part de ce temps, puis par observable la part, la durée, le nombre et le taux par heure de ce temps. Les résultats de chaque chronique sont ceux de `calculateConditionalStatistics` (vérifié sur des chroniques tirées au hasard, `projects-conditions.test.ts`). Une chronique est laissée de côté si son protocole n’a pas l’un des observables. Si les conditions n’y sont jamais remplies, elle vaut 0 dans `spans` et `spanShares` et reste hors des autres lignes et de `n`.
- `projectConditional(view,targetCategory,conditionCode)`, employé par le MCP, est le cas d’une seule condition « On ». Il répartit en pourcentages la durée comptée des fenêtres où l’état choisi d’une autre catégorie continue est vrai, comme la page Statistiques de la chronique. Le reste de ces fenêtres est du temps non codé dans la cible. Sans fenêtre, la chronique ne participe pas.
- `projectAgreement(view,categoryKey,secondId,toleranceSeconds)` compare deux codages continus aux secondes entières communes. Tolérance entière de 0 à 60 secondes. Les intervalles sont traités sans allouer une case par seconde. Chaque sens cherche le même code dans la fenêtre de tolérance. Retour null si paire indisponible, sinon `{n,alignment,codedByBothMs,observedMs,po,k,reference,second,diff,top,onlyOne}`. `onlyOne` nomme les observables présents dans un seul des deux protocoles : leur temps compte comme un désaccord. `n` compte les secondes codées par les deux, `codedByBothMs` la même durée en millisecondes et `observedMs` la durée observée de la référence (les pauses suivent le réglage du projet) : l’écran dit « sur X de Y codés par les deux ». `alignment` vaut `clock` quand les deux enregistrements se chevauchent en heure réelle (le second est décalé de `row.shift`) et `elapsed` sinon (alignement sur les débuts). `po` et `k` sont les moyennes symétriques du taux entre 0 et 1 et du kappa de Cohen. Un tiret indique un kappa indéfini. Les bandes et les désaccords de référence `{a,b,start,end}` sont en secondes. `top` agrège les cinq premiers couples par durée et nombre.
- `projectTables(view)` donne trois tableaux d’objets `shared,own,chronicles` pour Excel et CSV. Colonnes de groupe `group,category,observable,n,size,percentage,perHour,gap`. Détail `group,chronicle,category,observable,duration,onDuration,onCount,onPercentage,perHour`. L’export garde les nombres, laisse les valeurs nulles vides et traduit les en-têtes. Les textes pouvant amorcer une formule sont préfixés d’une apostrophe.

## Fichier et transactions

`writeProjectFile(data,sources,chronicles)` prend dans l’ordre des membres les protocoles avec identifiants et les objets [`.jchronic`](../chronic.md) produits par `buildChronicExport`. Il rend du JSON UTF-8. `readProjectFile(text)` valide l’enveloppe, les champs autorisés, types, dates, références, tailles et associations avant toute insertion. `ProjectFile` vaut `{format:"actograph-project",version:1,project,chronicles:IJchronicImport[]}`. Le projet reprend `ProjectData` avec des membres `{name,values,secondOf,bindings}` dans l’ordre des chroniques. `secondOf` est un indice à partir de zéro ou null, comme les entrées de `separate`. Les liaisons `[position,name,key]` utilisent l’ordre du protocole aplati, catégorie puis enfants, à partir de zéro. Les clés locales de projet sont conservées. Aucun identifiant de base ne sert de référence. L’ordre des chroniques du fichier est celui du projet, et `display.scale` voyage avec `display`.

**Versions antérieures à la 3.6.0.** Un projet dont la hauteur est réglée porte le champ `scale`, qu’elles refusent : le projet ne s’y ouvre pas (`PROJECT_INVALID`) et son fichier ne s’y importe pas (`PROJECT_FILE_INVALID`). Un projet à 100 % n’a pas ce champ et n’est pas concerné.

Limites de 25 Mio sur le web et 100 Mio sur le bureau, 300 000 relevés au total sur le web, 300 chroniques, 100 000 relevés et 5 000 éléments de protocole par chronique. Un protocole accepté par l’import ordinaire l’est aussi ici, noms en double compris. Si une chronique ne peut pas être écrite, l’erreur la nomme. Retirer une chronique convertie en Parcours avant export. Les chemins vidéo suivent le format individuel, les vidéos ne sont pas incluses. L’import crée de nouvelles chroniques, suffixe les noms de chroniques et de projet déjà utilisés, attribue de nouveaux identifiants, puis appelle `bindProjectFile(file,sources)`. Une erreur annule tout. La place nécessaire est réservée en une fois sous le verrou du compte web (300 chroniques actives par défaut). Une copie de projet ne consomme aucune place.

## Persistance et outils MCP

Le contrôleur HTTP ouvre la transaction commune aux écritures de chroniques avec `ProjectsService.run`. Les [outils MCP](mcp.md#projets-de-comparaison) utilisent le même service dans leur transaction, avec le propriétaire vérifié. `list_projects`, `get_project`, `get_project_statistics` et `export_project` lisent les projets. L’export MCP retire les chemins locaux des vidéos. L’import se fait dans l’application.

`edit_project` crée, modifie, copie ou supprime. Ses opérations acceptent `order` et `display.scale`. Une simulation avec `dryRun` vérifie les membres et calcule les avertissements avec les mêmes périodes et plafonds que l’analyse. `requestId` évite de répéter une écriture. Un lot forme une intervention. Le journal séparé `mcp_project_interventions` conserve les états pendant 30 jours dans le budget du compte. L’annulation vérifie la révision. La suppression d’un projet, y compris par annulation de sa création ou de sa copie, demande confirmation. Annuler une modification de chronique ne rétablit pas une ancienne configuration de projet.

Une ouverture normale mémorise les nouvelles associations automatiques. SQLite sérialise les transactions sur la connexion. PostgreSQL verrouille le propriétaire puis les chroniques par identifiant croissant. `projects` conserve le propriétaire, le nom, la description, la révision, la date et la configuration JSON. `project_members` garde la position et le JSON des valeurs, de la référence et des liaisons. Sa clé primaire est `(projectId,observationId)`. Une suppression logique masque le membre, une restauration le retrouve à sa place. Après un changement d’ordre, les membres à la corbeille gardent leur position et les membres visibles se répartissent les leurs dans l’ordre demandé. Les clés étrangères en cascade effacent les liens lors d’une suppression définitive, jamais les chroniques lors de la suppression d’un projet.

## Mesures

Après compilation de core, `node scripts/benchmark-projects.cjs` traite 300 chroniques de 700 relevés et chronomètre la préparation, la recherche de doublons, les lignes, les changements de groupe et l’analyse. Avec la [pile web locale](../web.md#tests-reproductibles) et Chromium installés, `node e2e/web/benchmark-projects.cjs` crée un compte de test, mesure le délai d’affichage du graphe replié, le défilement à 300 chroniques puis supprime le compte. Ces mesures excluent le réseau, dépendent du poste et restent hors CI.
