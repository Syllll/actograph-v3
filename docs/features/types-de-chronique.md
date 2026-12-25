# Types de chronique

Le **type** dit ce qu'est une chronique : base de temps, saisie, vidéo. L'**interface** dit sur quel écran on la travaille : [Atelier](atelier.md) ou interface complète. Les deux sont décrits dans `packages/core/src/chronicle-types/`, partagé avec l'API et le front. Décisions : [plan du 24 décembre 2026](../plans/20261224-types-de-chronique.md).

## Les cinq types

| Identifiant | Libellé | Base de temps (`mode`) | Saisie (`meta.entryMode`) | Vidéo (`videoPath`) | Interfaces (défaut en premier) |
|---|---|---|---|---|---|
| `direct` | En direct | dates (`calendar`) | en direct | sans | complète |
| `chronometer` | Chronomètre | durées (`chronometer`) | en direct | sans | complète |
| `video` | Vidéo | durées | en direct | avec | complète |
| `manual` | Saisie manuelle | dates ou durées | manuelle (`manual`) | indifférente | complète |
| `parcours` | [Parcours](parcours.md) | dates | manuelle | sans | Atelier, complète |

Ces trois colonnes de faits sont ce dont le moteur, les statistiques et la saisie ont besoin. L'Atelier, le moteur du graphe et les statistiques ignorent le type.

## Où le type est enregistré

Dans `observation.meta.chronicleType`, écrit à la création (`buildChronicleCreation`) et à chaque conversion. L'interface choisie est dans `meta.interface` (`atelier` ou `full`), écrite seulement quand on change d'interface.

Ni `mode` ni une nouvelle colonne : la version de production 3.1.3 efface à l'import un `mode` qu'elle ne connaît pas, et perdrait une colonne à l'export. Elle conserve en revanche les clés de `meta` qu'elle ne connaît pas. Aucune migration de base ni changement de format `.jchronic` n'est donc nécessaire.

## Résolution

Les faits restent la vérité ; le type déclaré n'est retenu que s'il est compatible avec eux (`resolve.ts`) :

1. `meta.chronicleType`, s'il est connu. À défaut, `meta.interface === 'parcours'` vaut déclaration de Parcours.
2. Si la déclaration contredit les faits (ou manque), le type est déduit : saisie manuelle → `manual` ; sinon vidéo → `video` ; sinon durées → `chronometer` ; sinon `direct`.

`parcours` a les faits d'une saisie manuelle : il n'est jamais déduit (`mustBeDeclared`). Les chroniques existantes ont ainsi un type sans migration, et une ancienne version qui change un fait (joindre une vidéo, par exemple) ne rend pas le type faux. **Une vidéo ne compte qu'en durées**, comme à l'écran : sur une chronique en dates, un `videoPath` resté là (import, ancienne bascule de mode) est sans effet, et la chronique est une observation en direct, une saisie manuelle ou un Parcours. Un `mode` nul ou absent vaut dates ; un `meta` invalide est lu comme vide.

L'interface suit le même principe (`resolveChronicleInterface`) : la préférence si le type la propose, sinon l'interface par défaut du type. L'ancienne valeur `parcours` se lit `atelier`.

## Interface : un réglage séparé du type

Basculer entre Atelier et interface complète n'écrit que `meta.interface` (`chronicleInterfaceMetaPatch`) : le type, les relevés et le protocole ne changent pas. Seule exception, un Parcours 3.1.12 ou 3.1.13 : son type est écrit en même temps, sinon remplacer la clé le ferait perdre. Voir [Atelier](atelier.md#type-interface-et-navigation).

## Conversions

`planChronicleConversion(observation, cible, contexte)` n'écrit rien : il renvoie ce qui bloque (`blockers`), ce qui change (`effects`), si le retour est possible, s'il manque un fichier vidéo, et le PATCH à envoyer. Les règles sont écrites **par axe**, jamais par paire de types ; une conversion est possible si chaque axe qui change l'autorise.

| Axe qui change | Refusé si | Code |
|---|---|---|
| Dates ↔ durées | la chronique a des relevés (hors Début automatique), ou une vidéo | `timeBasisHasReadings`, `timeBasisHasVideo` |
| Saisie manuelle → en direct | la chronique a des relevés (hors Début automatique) | `entryToLiveHasReadings` |
| Saisie en direct ↔ manuelle | un enregistrement est en cours (pause comprise) | `entryWhileRecording` |
| Ajout d'une vidéo | la session a déjà démarré | `videoRecordingStarted` |
| Vidéo jointe, vers un type sans vidéo | toujours | `videoCannotBeRemoved` |

Une saisie à la main (Saisie manuelle, Parcours) ne passe à un type enregistré en direct (En direct, Chronomètre, Vidéo) que sur une chronique vide : cela permet de corriger un mauvais choix à la création, pas de prolonger en direct des relevés saisis. Le sens inverse et Parcours ↔ Saisie manuelle restent permis avec des relevés. Des relevés n'empêchent pas de joindre une vidéo si ni la base de temps ni la saisie ne changent (un Chronomètre vers Vidéo).

Deux conversions sont sans retour (`noReturnReason`) : joindre une vidéo (`videoAttached`), et passer en saisie manuelle une chronique en direct qui a des relevés (`readingsStayManual`).

**Début automatique.** Une saisie manuelle ou un Parcours sans relevé reçoit un Début à l'ouverture (`ensureManualStart`). Tant qu'il est le seul relevé (`hasOnlyAutomaticStart`), il ne compte pas comme un relevé, même si sa date a été modifiée : la base de temps peut encore changer. Si elle change, ou si la saisie devient directe (`plan.dropsAutomaticStart`), `convertTo` le supprime avant d'envoyer le PATCH, par `applyRangeOperations`, comme les autres suppressions en lot : les autres fenêtres la reçoivent. Si la suppression échoue, rien n'est converti ; si c'est le PATCH, le Début est remis à sa date. Une cible manuelle reçoit ensuite un nouveau Début dans sa base de temps ; en direct, « Démarrer » pose le sien.

**Fichier vidéo sur une chronique en dates.** Il n'est jamais effacé et ne gêne pas une conversion qui reste en dates. Passer en durées le remet en service : vers Vidéo, il n'est pas redemandé ; vers Chronomètre, la conversion est refusée, car ce type est sans vidéo.

Le PATCH écrit `meta.chronicleType`, ajuste `meta.entryMode` et retire `meta.interface` : la chronique prend l'interface par défaut de son nouveau type. Il écrit `mode` ou `videoPath` seulement s'ils changent. Il pose `endRequired` quand la saisie devient manuelle, et les réglages de `conversionMeta` du type visé (pour Parcours, `newCategoryDefaults`), seulement s'ils sont absents. Quand la saisie devient directe, il retire `newCategoryDefaults` (valeur `null`) : sans cela, les nouvelles catégories d'une observation en direct resteraient des frises à fin explicite. C'est le seul réglage retiré ; les réglages d'affichage (`timeDisplayFormat`, frises, vue Plages) ne changent jamais. Aucun relevé saisi et aucun élément du protocole n'est modifié.

Les effets annoncés comparent l'interface réellement ouverte avant et après : un Parcours déjà en interface complète, converti en Saisie manuelle, n'annonce pas de changement d'écran. De Vidéo à Saisie manuelle, `videoHidden` prévient que le lecteur disparaît alors que le fichier reste joint.

**Message de confirmation.** Le dialogue dit d'abord ce qu'est la chronique et ce qu'elle va devenir (formes avec article dans `presentation.ts`), puis ce que deviennent les données, puis ce qui change (`conversionMessage`). « Vos données ne changent pas » n'est affiché que si aucun effet ne touche au Début automatique ni aux annotations. Les conséquences indirectes (Fin manquante, heures masquées, réglage des nouvelles catégories) sont aussi des effets du plan (`consequenceEffects`), jamais des conditions dans le composant.

Côté front, `useChronicleType().convertTo` envoie ce PATCH en une seule requête, seule dans la file d'écriture de `meta`, après avoir refait le plan. La puce de type de la chronique ouverte, et les entrées « Changer de type » des menus, ouvrent `ConvertChronicleDialog` par `requestChronicleTypeChange()` ; « Attacher une vidéo » passe par la même conversion (`useAttachVideo`). Les textes des refus et des effets sont dans `front/src/chronicle-types/conversion-texts.ts`. L'API ne valide pas les conversions : les règles sont dans le paquet partagé, elle pourra les appeler.

## Ouvrir l'Atelier à un autre type

Ajouter `'atelier'` à ses `interfaces` dans `CHRONICLE_TYPES` (`registry.ts`), à la suite pour garder l'interface complète par défaut. Menu, bascule, redirections et page d'arrivée suivent. L'écran traite déjà les durées et les chroniques enregistrées en direct (voir [Atelier](atelier.md)) ; les vérifier à l'écran avant de l'ouvrir. Les tests qui figent le registre (`registry.test.ts`) sont à mettre à jour.

Aujourd'hui, l'Atelier est réservé à Parcours.

## Ajouter un type

1. `registry.ts` : ajouter l'identifiant à `CHRONICLE_TYPE_IDS` et sa définition à `CHRONICLE_TYPES`. Le `Record` est exhaustif. Si les faits ne suffisent pas à le reconnaître, `mustBeDeclared: true` ; s'il introduit un fait nouveau, compléter `resolve.ts` et l'axe correspondant de `conversion.ts`.
2. `front/src/chronicle-types/presentation.ts` : icône, couleurs, champs de création, et sa place dans `CHRONICLE_TYPE_ORDER`.
3. Libellés `chronicleTypes.<id>` en français et en anglais.
4. Tests : ajouter la ligne et la colonne du type aux tables de `registry.test.ts` et `conversion.test.ts`, et l'identifiant aux motifs du test de garde.

Un nouveau blocage ou effet de conversion exige son texte : sans lui, `conversion-texts.ts` ne compile pas.

## Gardes de test

| Test | Ce qu'il protège |
|---|---|
| `packages/core/src/__tests__/chronicle-types/registry.test.ts` | Contenu du registre |
| `resolve.test.ts`, `creation.test.ts`, `conversion.test.ts` (même dossier) | Résolution, valeurs de départ, conversions entre tous les types |
| `fichier.test.ts` (même dossier) | Type et interface conservés à travers un fichier `.jchronic` |
| `front/src/chronicle-types/chronicle-type-guard.test.ts` | Dans `front/src` : pas de lecture directe de `meta.chronicleType`, `meta.interface` ni `meta.entryMode`, pas de comparaison à un identifiant de type ou d'interface ni de test d'appartenance à une liste littérale, interface lue par la seule navigation ; aucune mention dans l'Atelier (sauf le bandeau `ChronicleHeader`, nommé), le moteur et les statistiques |
| `front/src/chronicle-types/automatic-start.test.ts` | Début automatique : aller-retour, ordre, échecs, autres fenêtres |
| `front/src/chronicle-types/presentation.test.ts` | Chaque type a sa présentation, ses textes et les champs conformes à ses règles |

La même garde interdit de nommer `entryMode` dans `front/src` hors tests : le front et l'API lisent la saisie par `isManualEntry` de core. Elle ne parcourt pas `api/src`.

## Compatibilité

**Production 3.1.3.** Un fichier exporté par la version actuelle, importé puis réexporté par le code de l'étiquette `prod-v3.1.3`, garde `chronicleType` et `interface`, y compris après modification d'un réglage de `meta`. Vérifié le 24 décembre 2026 sur les services d'import, d'export et de modification de l'API 3.1.3 (base SQLite en mémoire), pour les cinq types, les Parcours avec et sans interface choisie, un Parcours 3.1.13 et l'exemple. Seuls écarts relevés au réexport : `supportCategoryId: null` et les descriptions vides sont omis. L'interface de la 3.1.3 n'a pas été lancée ; elle ignore ces clés et affiche la chronique dans ses écrans habituels. Ce contrôle n'est pas rejoué automatiquement : `fichier.test.ts` ne fige que la partie assurée par le code actuel.

**Versions de test sur une chronique actuelle** : la 3.1.13 ne reconnaît que `interface: 'parcours'` ; elle ouvre un Parcours actuel dans l'interface complète.

**Mobile** : il n'affiche pas le nom du type, mais interroge le registre (`mobile/src/utils/chronicle-recording.ts`) :

- une saisie manuelle (dont Parcours) ou une vidéo se **consulte seulement** : relevés et graphe, sans bouton d'enregistrement ; un commentaire peut être ajouté à un relevé existant. « Nouvelle observation » crée une chronique en direct, en dates ou au chronomètre, avec le même protocole ; la vidéo et les réglages propres à la saisie manuelle ne suivent pas ;
- une chronique au chronomètre s'enregistre en durées depuis le zéro du chronomètre, comme sur le bureau. Le temps s'arrête en pause et entre deux séances. L'origine réelle est gardée dans la base du téléphone (`observations.chronometer_origin`), pour survivre à la fermeture de l'application, et n'est jamais exportée ;
- d'anciennes versions du mobile écrivaient des dates réelles dans ces chroniques : elles se lisent, se poursuivent, se recopient et s'exportent en dates. Une chronique vide importée par ces versions (toujours marquée au chronomètre, sans `meta`) repasse en dates à la mise à jour de la base.

`meta`, `videoPath`, les descriptions et toutes les préférences graphiques du protocole reviennent au bureau tels quels.

### Chroniques des versions de test 3.1.12 et 3.1.13

Ces versions n'enregistraient pas de type : `meta.interface = 'parcours'` disait seulement que l'Atelier était activé. Aucune donnée n'est perdue, mais l'écran d'ouverture peut changer :

- une saisie manuelle en dates avec l'Atelier activé est lue comme Parcours et s'ouvre dans l'Atelier ;
- une chronique d'un autre type (en direct, chronomètre, vidéo, saisie manuelle en durées) sur laquelle l'Atelier avait été activé s'ouvre désormais dans l'interface complète ;
- un Parcours repassé en interface complète n'a plus la clé : il est lu comme Saisie manuelle, et se reconvertit en Parcours par le dialogue « Changer de type ».

L'ancienne clé est remplacée à la première bascule d'interface (le type est alors écrit) ou retirée par une conversion.
