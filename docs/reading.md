# Relevés : collecte, édition et synchronisation

Ce guide décrit le code de `main`. Ce qui n’est pas encore dans la version officielle est signalé dans la [page produit](product.md#ce-qui-est-disponible-ce-qui-est-en-test).

Un relevé (`reading`) porte un nom, une description optionnelle, un type et un horodatage dans une observation. Les types frontend sont dans `front/src/services/observations/interface.ts`, les types communs dans `packages/core/src/`.

## Types et temps

| Type | Valeur | Sens |
|---|---|---|
| START | `start` | Début de session |
| STOP | `stop` | Fin de session |
| PAUSE_START | `pause_start` | Début de pause |
| PAUSE_END | `pause_end` | Reprise |
| DATA | `data` | Observable ou commentaire |

Un DATA référence l'observable par **son nom**, pas par un ID de protocole. Un commentaire ajouté dans la table est un DATA dont le nom commence par `# `.

Les objets locaux utilisent `Date` ; `readingService.createMany` et `updateMany` sérialisent les objets Date en chaînes ISO avec millisecondes, attendues par la validation backend `IsDateString`.

- **Calendrier** : date et heure réelles. La barre d'observation et l'éditeur de relevés utilisent le fuseau enregistré dans `observation.meta.timeZone` lorsqu'il est valide. Les anciennes chroniques sans ce champ utilisent le fuseau de la machine.
- **Chronomètre** : `dateTime = CHRONOMETER_T0 + durée`, t0 étant le 9 février 1989 à 00:00:00 UTC.
- **Vidéo** : mode chronomètre avec `dateTime = t0 + video.currentTime`, y compris avant le premier démarrage.

L'interface affiche des dates/heures en calendrier et des durées en chronomètre. Le passage de l'un à l'autre se fait par un changement de type, seulement si la chronique ne contient pas de relevés (le Début posé automatiquement en saisie manuelle ne compte pas) et n'a pas de vidéo attachée. Voir [types de chronique](features/types-de-chronique.md#conversions).

### Dates seules

Avec le format d'affichage « date » (`observation.meta.timeDisplayFormat = 'dateOnly'`), la saisie et l'affichage se font en dates seules `JJ/MM/AAAA`. L'instant enregistré est midi ce jour-là dans le fuseau de la chronique (`parseCalendarDateAtNoonInTimeZone` dans `core`) : midi reste dans le même jour civil malgré les changements d'heure. La chronique d'exemple Parcours, qui déclare le fuseau `Europe/Paris`, garde ce fuseau à la copie pour que chaque relevé reste sur son jour. Une plage dont le début et la fin tombent le même jour va de midi à 23:59.

### Dates anciennes

Les dates vont de l'an 1 à l'an 9999, dans le calendrier grégorien prolongé vers le passé : avant 1582, une source en calendrier julien peut différer de plusieurs jours. L'année s'écrit toujours sur quatre chiffres (`04/03/0987`). Les dates avant notre ère ne sont pas prises en charge : la saisie les refuse, et l'import d'un `.jchronic` qui en contient échoue avec un message.

## Session de collecte en direct, au chronomètre ou en vidéo

La barre `ObservationSessionBar` utilise les actions communes dans `observation-session-actions.ts` :

- Démarrer appelle `startTimer`, crée START au premier démarrage de la session
  courante, même en présence d'anciens START. Reprendre termine une pause de
  la session en mémoire. Les marqueurs historiques ne font pas apparaître
  Terminer et ne déclenchent pas l'initialisation automatique d'observables.
- Pause appelle `pauseTimer` ; elle ne crée pas STOP.
- Terminer demande confirmation, appelle `stopTimer`, crée STOP et déclenche `autoCorrectReadings(true)`.
- La fin de vidéo met en pause sans appliquer la confirmation/correction du parcours Terminer.

En calendrier, les observables sont verrouillés pendant la pause ; en chronomètre, on peut saisir au temps figé. Aucun PAUSE_START/PAUSE_END n'est créé automatiquement pour une vidéo. Les états continus traversent les pauses, et STOP clôture les segments. Voir [pauses](pauses.md) pour les règles du graphe et des statistiques.

## Édition dans la table

`front/src/pages/userspace/observation/_components/readings-side/` regroupe la table, la barre d'outils et les dialogues :

- Le bouton **+** de l'en-tête Libellé copie le relevé sélectionné, avec le
  même horodatage, type, nom et description. Sans sélection, il copie le
  dernier relevé ; dans une table vide, il crée le premier relevé.
- Un **+** toujours visible dans les actions de chaque ligne, juste avant le
  crayon, copie explicitement ce relevé, indépendamment de la sélection.
  Le bouton fonctionne à la souris, au clavier et au tactile, avec une cible
  d'au moins 24 × 24 px. La touche **Inser** ou **+** sur une ligne focalisée
  déclenche le même ajout local. Le bouton interligne et sa gouttière dans
  la cellule Libellé ont été retirés.
- L'ajout valide d'abord les brouillons des champs. Un horodatage invalide
  bloque la copie et conserve le brouillon pour correction. Aucun dialogue
  d'édition ne s'ouvre ; la nouvelle ligne est sélectionnée et son horodatage
  reçoit le focus, avec une position de travail au centre de la zone visible.
  La copie conserve l'heure de la source, sans inventer un instant intermédiaire.
  Le tri d'affichage reste inchangé. Une recherche active est conservée ; si
  elle masque le nouveau relevé, une notification propose **Effacer le filtre**
  pour le révéler et lui rendre le focus s'il reste sélectionné.
- Cliquer sur une ligne, entrer dans un de ses champs ou utiliser Entrée/Espace
  sur la ligne permet de la sélectionner. Le crayon ouvre son formulaire
  d'édition. Les touches des champs conservent leur comportement habituel.
- Ajout d'un commentaire.
- Le libellé d'un observable s'édite directement dans la ligne. La flèche
  adjacente et le formulaire du crayon utilisent le même sélecteur : une
  colonne par catégorie, un repère coloré et la sélection courante. Les
  colonnes reviennent à la ligne et le panneau défile si nécessaire. Les
  flèches, Début/Fin, Tab et les boutons natifs permettent la navigation au
  clavier ; Échap ferme le menu. Le formulaire conserve la saisie libre et
  filtre les propositions pendant la frappe, sans imposer un nom du protocole.
  Les notes et l'horodatage sont conservés lors du changement de libellé. Un
  libellé vide est annulé ; Échap restaure la valeur précédente. Le crayon
  reste disponible pour la description et les autres champs.
- Un repère coloré près du libellé indique la catégorie, dont le nom apparaît
  aussi dans l'information accessible. La couleur explicite de la catégorie
  est prioritaire ; sinon une attribution fondée sur les IDs évite les
  collisions de couleurs automatiques et reste stable après renommage ou
  réordonnancement. Les anciens homonymes restent neutres. Ce
  repérage ne modifie pas les préférences du protocole ni les graphes ; les
  commentaires, événements de session et erreurs gardent leur traitement.
- Les horodatages utilisent des chiffres à position fixe :
  `JJ/MM/AAAA HH:mm:ss.SSS` en calendrier, `DDDj HH:mm:ss.SSS` en durée.
  La saisie peut commencer dans n'importe quel segment et avancer à la suite.
  Les séparateurs ne se déplacent pas et les chiffres excédentaires ne
  débordent pas. Les jours des durées existantes peuvent dépasser trois
  chiffres. Entrée ou la perte de focus valide ; Échap revient à la valeur
  persistée. Une date impossible, une heure inexistante dans le fuseau ou
  une durée hors plage reste en erreur sans remplacer l'horodatage enregistré.
- Le brouillon d'un horodatage reste modifiable et validable quand une ligne
  sort puis revient dans la zone de défilement virtuelle, ou reçoit son ID.
- Recherche par nom, description ou ID et compteur de résultats.
- Remplacement des occurrences de la recherche dans les noms après confirmation.
- Suppression individuelle et effacement complet avec confirmation.
- Tri chronologique ; les relevés qui partagent le même instant gardent un ordre
  stable via `sortOrder`, persisté en base et conservé dans les fichiers
  `.jchronic`. L'API et les utilitaires d'analyse trient par date, puis sur
  `sortOrder` ou l'ID à défaut, et enfin sur l'ID. Les horodatages restent
  identiques à leur valeur saisie.

Le panneau se dimensionne selon le contenu, avec un splitter pour l'ajuster.
Un espace de présentation après le dernier relevé permet de l'amener sous
l'en-tête fixe, sans ajouter de donnée aux compteurs ou exports. Sa hauteur
suit les redimensionnements du tableau. Une sélection par clic ou focus ne
recentre pas la vue. Les sélections externes hors écran restent révélées. Un
bandeau signale les relevés orphelins après un STOP, entre deux sessions ou
après le dernier arrêt. Le graphe et les statistiques les écartent de l'analyse.
Ils restent dans la table et dans les exports de relevés.

Un autre bandeau indique les libellés sans observable correspondant ou
présents plusieurs fois dans le protocole. **Afficher** filtre la table sur
les relevés sans correspondance ou ambigus. **Afficher tous les relevés**
retire ce filtre.
Les marqueurs de session et les commentaires commençant par `#` sont exclus
du diagnostic de correspondance.

## Parcours de saisie manuelle

L'entrée **Saisie manuelle** de Nouvelle chronique conserve le choix dans
`observation.meta.entryMode = 'manual'`. Le mode temporel reste Calendrier ou
Chronomètre. La création propose un protocole nouveau ou la copie d'un
protocole existant. Ce choix survit à la réouverture et à l'export/réimport.
Les actions de timer sont inactives dans ce parcours, y compris lorsqu'un
ancien callback les appelle. L'ajout par les observables copie le contexte
temporel sélectionné sans nécessiter de START ni injecter l'heure courante.

**Début : le START.** Le START gouverne le début du graphe et des statistiques
dans toute chronique, saisie manuelle comprise. Quand une date saisie précède
le START, l'application propose de le reculer à cette date
(`use-chronicle-start.ts`) : le relevé est enregistré dans tous
les cas, mais il reste hors de l'analyse si le START n'est pas reculé. Aucune
chronique existante n'est modifiée d'elle-même. Un import CSV ou Excel qui
ajoute des relevés avant le START déclenche la même proposition, dans toute
chronique en mode calendrier ; au chronomètre, seulement en saisie manuelle.

**Relevé Fin obligatoire (`endRequired`).** Une chronique créée en saisie
manuelle reçoit `meta.endRequired = true` : sans relevé Fin, rien ne dit quand
elle s'arrête (`isRequiredEndMissing` dans `core`). La page Statistiques
n'affiche alors aucun chiffre et n'exporte rien : elle demande la fin et permet
de l'ajouter en choisissant sa date (`use-chronicle-end.ts`). Le graphe reste
visible et s'arrête au dernier relevé, avec un avertissement et la même action.
Une chronique manuelle plus ancienne n'a pas cette clé : elle garde ses
statistiques jusqu'au dernier relevé, avec l'avertissement « provisoires ». Une
observation en direct n'est jamais concernée, même en pause.

**Vue Plages.** La liste des relevés d'une chronique en saisie manuelle
propose une bascule « Relevés / Plages », mémorisée dans
`meta.readingsView`. La vue Plages (`StateRangesTable.vue`) affiche pour
chaque catégorie continue l'observable, le début, la fin et la durée de
chaque plage, calculés par `readingsToRanges` (`core/utils/state-ranges.ts`).
Une plage se termine au relevé suivant de la catégorie, à son relevé de fin
explicite, au STOP, ou reste ouverte. Au même instant, un relevé de fin passe
avant l'état, quel que soit l'ordre de saisie. On peut y ajouter ou modifier
une plage : un conflit avec une plage voisine ouvre un dialogue d'ajustement
(raccourcir ou découper la voisine) qui montre l'avant et l'après, et rien
n'est écrit avant l'accord.
La durée d'une plage est la différence civile entre ses deux dates, dans le
fuseau de la chronique : du 01/09/2009 au 01/07/2013, « 3 ans 10 mois » ; du
01/02 au 01/03, « 1 mois ». L'heure d'été et l'heure solaire d'avant 1911 n'y
changent rien. Au chronomètre, ou pour une plage courte d'une chronique avec
heures, elle suit le format des statistiques.

**Durées des statistiques.** Une durée de statistique est une somme sans date
de départ (`statistics-duration.utils.ts`) : sous un an, en jours (« 306 j ») ;
à partir d'un an, en années et mois arrondis au mois le plus proche
(« 3 ans 10 mois »), un an valant 365,2425 jours. En dates seules, jamais
d'heures ni de minutes (« 31 j », « 1 j » pour la nuit du changement d'heure).
Une chronique de 60 jours ou moins avec heures garde le format historique
(« 2j 3h 4min »), dans les unités de la langue. Un état compte de midi à midi :
du 1er au 3 du mois, 2 jours. La durée d'une catégorie ponctuelle s'affiche
« — », et les lignes de pauses disparaissent quand il n'y en a aucune.

**Sessions.** Dans les statistiques comme dans le graphe et les plages, un STOP
clôt l'état en cours : après une reprise (START), rien n'est « on » avant le
prochain relevé de la catégorie. Un état encore ouvert faute de STOP dure
jusqu'au dernier relevé, en vue globale comme dans les statistiques conditionnelles. La durée totale
reste mesurée du premier START au dernier STOP, coupures entre sessions
comprises.

**Écriture groupée.** L'édition d'une plage produit un lot de suppressions,
de mises à jour et de créations envoyé à `POST /observations/readings/batch`,
écrit en une seule transaction : tout ou rien. Une mise à jour y désigne un
relevé enregistré par son identifiant, jamais par `tempId` seul, et un même
identifiant ne peut pas figurer deux fois dans le lot, mises à jour et
suppressions confondues.

## Échange CSV et Excel

Utiliser **Importer** ou **Exporter** dans l'en-tête du panneau Relevés de la
chronique ouverte. L'export inclut toute la table, même si une recherche filtre
l'affichage. **Ajouter** insère les lignes importées avec leurs temps et leurs
types. Les doublons potentiels sont signalés et conservés. **Remplacer**
substitue toutes les lignes après confirmation et crée une copie récupérable
de la chronique. Le protocole est conservé dans les deux cas.

Pour un fichier externe, les colonnes requises sont `name`, `type` et
`timestamp` en calendrier ou `time_ms` en chronomètre. Utiliser un horodatage
ISO 8601 avec fuseau explicite, par exemple `2026-10-11T09:00:00.000+02:00`.
En chronomètre, `time_ms` contient des millisecondes entières à partir du
zéro du chronomètre. La colonne `order` permet d'ordonner les relevés
simultanés. Lorsqu'elle est omise, le fichier donne leur ordre. Le mode
déclaré dans un fichier ActoGraph doit correspondre à celui de la chronique.

Le panneau accepte aussi l'export texte ActoGraph V1 (`.txt`). Pour un fichier
calendrier V1, renseigner le fuseau IANA d'origine, par exemple
`Europe/Paris`. Le parcours complet et le choix d'une feuille Excel figurent
dans [échanges tabulaires](chronic.md#échanger-des-relevés-ou-un-protocole).

## Synchronisation avec l'API locale

`use-observation/use-readings.ts` maintient l'état courant et l'état déjà synchronisé. Les créations locales reçoivent un `tempId` UUID pour les corréler aux lignes renvoyées par le backend. La synchronisation détermine les créations, mises à jour et suppressions, puis utilise les opérations par lot du service.

```typescript
import { readingService } from '@services/observations/reading.service';
import { ReadingTypeEnum } from '@services/observations/interface';

await readingService.createMany({
  observationId: 1,
  readings: [{
    name: 'Lecture',
    type: ReadingTypeEnum.DATA,
    dateTime: new Date('2026-10-11T09:01:00.000Z'),
    tempId: 'identifiant-temporaire-unique',
  }],
});

await readingService.updateMany({
  observationId: 1,
  readings: [{
    id: 12,
    name: 'Lecture individuelle',
    description: 'Description corrigée',
    type: ReadingTypeEnum.DATA,
    dateTime: new Date('2026-10-11T09:01:00.000Z'),
  }],
});

await readingService.deleteMany({ observationId: 1, ids: [12] });
```

Le service frontend n'expose pas de méthode `update()` individuelle : même pour une seule ligne, utiliser `updateMany`. Les mises à jour prennent les données complètes de chaque relevé (nom, type et date, plus description/tempId si présents). La suppression backend est logique (`deletedAt`).

Cette synchronisation concerne le frontend et son **API locale SQLite** ; elle n'est pas un transfert cloud. Les fichiers `.jchronic` et l'autosave sont décrits dans [chroniques](chronic.md).

## API Backend

Les routes sous `/observations/readings` vérifient JWT, rôles et accès à l'observation.

| Méthode | Route | Corps / usage |
|---|---|---|
| POST | `/observations/readings` | `{ observationId, readings: [...] }` pour création |
| PATCH | `/observations/readings` | `{ observationId, readings: [...] }` avec IDs pour mise à jour |
| POST | `/observations/readings/delete` | `{ observationId, ids: [...] }` |
| POST | `/observations/readings/batch` | `{ observationId, create?, update?, delete? }`, lot transactionnel (édition de plages) |
| GET | `/observations/readings/paginate` | Pagination, `observationId`, `searchString` |

Pour les paramètres de pagination complets et les validations, consulter `api/src/core/observations/controllers/reading.controller.ts` et le client `front/src/services/observations/reading.service.ts`.

## Correction automatique

Le calcul partagé vit dans `packages/core/src/utils/reading-auto-correct.ts`. Il renvoie les relevés corrigés et des codes `reason` stables. `AUTO_CORRECT_SYNTH_NAMES` définit les noms synthétiques ; l'application traduit ces valeurs via `front/src/composables/use-observation/auto-correct-i18n.ts`.

La correction se fait séance par séance : un Début qui suit une Fin ouvre une nouvelle séance (`splitReadingsBySession`). Les séances ne sont jamais réunies. Dans chacune, un seul Début et une seule Fin sont gardés, et la Fin est placée après le dernier relevé. Une observation terminée puis reprise garde donc ses deux séances.

Le composable applique les corrections aux données locales, puis les synchronise. La table permet une correction à la demande via `AutoCorrectReadingsDialog`. L'heure de fin confirmée est celle de la dernière séance. Terminer lance aussi ce parcours de correction ; Pause et la fin vidéo ne le font pas.

Les tests du core et des utilitaires frontend sont lancés depuis leurs dossiers par `yarn test --runInBand`. La [revue historique](reviews/20250115000000-auto-correct-shared-Sylvain-Meylan.md) conserve le contexte d'introduction du module.

## Dépannage

- Si une édition ne persiste pas, vérifier observation active, IDs/tempIds et réponse de synchronisation dans l'API.
- Si la date est refusée, vérifier le format ISO 8601, le fuseau et la sérialisation en chaîne ; garder les millisecondes.
- En chronomètre/vidéo, vérifier la conversion à partir de t0, pas à partir de l'heure murale.
- Si les noms ne correspondent plus au protocole, rechercher les renommages et les homonymes ; voir [protocoles](protocol.md).
- Pour l'intégration vidéo et les limites du média local, voir la [documentation de la feature](archives/20250115000000-integration-video-Sylvain-Meylan.md).
