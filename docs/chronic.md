# Chroniques, import et export

Ce guide décrit le code de `main`. Ce qui n’est pas encore dans la version officielle est signalé dans la [page produit](product.md#ce-qui-est-disponible-ce-qui-est-en-test).

Une **chronique** correspond à l'observation, ses métadonnées, son protocole et ses relevés. Les données courantes sont persistées dans SQLite. Le détail de la collecte et de la synchronisation locale est dans [relevés](reading.md).

## Formats proposés

| Format | Import bureau | Export bureau | Données échangées |
|---|---|---|---|
| `.jchronic` | Oui | Oui | JSON portable ActoGraph v3 |
| `.chronic` | Oui | Non | Format binaire historique V1, converti à l'import |
| CSV (`.csv`) et Excel (`.xlsx`) | Depuis Relevés ou Protocole, dans une chronique existante | Depuis Relevés ou Protocole | L'ensemble des relevés ou le protocole |
| Export texte ActoGraph V1 (`.txt`) | Depuis Relevés | Indisponible | Relevés V1 |

Une sauvegarde binaire `.chronic` permet aussi d'extraire uniquement le protocole depuis la page Protocole. La page Statistiques dispose de ses propres exports CSV ou Excel selon la vue. Les formats d'image sont décrits dans [graphiques](graph.md).

## Format `.jchronic`

L'API exporte la version de **format** `1.0.0`, distincte de la version de l'application. Exemple minimal :

```json
{
  "version": "1.0.0",
  "exportedAt": "2026-10-11T12:00:00.000Z",
  "observation": {
    "name": "Chronique de démonstration",
    "mode": "calendar",
    "createdAt": "2026-10-11T09:00:00.000Z",
    "updatedAt": "2026-10-11T10:00:00.000Z"
  },
  "protocol": {
    "name": "Protocole",
    "items": [
      {
        "type": "category",
        "name": "Activité",
        "order": 0,
        "children": [
          {
            "type": "observable",
            "name": "Lecture",
            "action": "continuous",
            "order": 0
          }
        ]
      }
    ]
  },
  "readings": [
    { "name": "Début", "type": "start", "dateTime": "2026-10-11T09:00:00.000Z" },
    { "name": "Lecture", "type": "data", "dateTime": "2026-10-11T09:01:00.000Z" },
    { "name": "Fin", "type": "stop", "dateTime": "2026-10-11T09:10:00.000Z" }
  ]
}
```

Les champs optionnels comprennent les descriptions, `observation.videoPath`, `observation.meta` (par exemple `entryMode`, `timeZone` ou `uiScale`) et les préférences graphiques du protocole. L'export retire les IDs de base et les UUID d'items. Les références graphiques aux catégories sont rendues portables puis résolues lors de l'import. Les relevés sont exportés en ordre chronologique avec des dates ISO 8601 UTC. L'ordre des relevés simultanés est conservé dans le tableau. Lorsque des relevés simultanés avec et sans `sortOrder` coexistent, l'export explicite l'ordre du groupe pour préserver le résultat après import.

La vidéo n'est **pas** incorporée : seul son chemin est conservé. Sur une autre machine, il faut disposer du média et sélectionner un chemin valable. En mode chronomètre, les dates représentent `t0 + durée`, avec t0 au 9 février 1989 à 00:00:00 UTC.

## Export et Enregistrer sous

Le client frontend demande `GET /observations/:id/export`. L'API contrôle l'accès à l'observation, charge protocole/relevés et construit le JSON portable. Electron affiche le dialogue de sauvegarde et écrit le fichier :

```typescript
import { exportService } from '@services/observations/export.service';

const filePath = await exportService.exportObservation(currentObservation);
```

L'observation doit avoir un ID persisté. Une annulation du dialogue ne constitue pas une erreur d'export.

**Quitter pendant un enregistrement.** Toute action qui ouvre ou ferme une chronique (ouvrir, créer, importer, copier, fusionner, télécharger du cloud, restaurer une sauvegarde, fermer, se déconnecter) appelle d'abord `leaveRecording()` de `use-leave-recording` : une question, puis la même fin de séance que **Terminer**, relevés enregistrés. Annuler laisse la séance continuer.

**Fermer l'application pendant un enregistrement.**

- Bureau : fermer la fenêtre, quitter ou installer une mise à jour pose la même question. Le processus principal retient la fermeture (`recording-close-guard.ts`) seulement si la fenêtre a annoncé une séance (`recording-close.ts`), et n'attend que 3 secondes une fenêtre qui ne répond plus. L'arrêt de l'ordinateur, la fermeture de session et le plantage de la fenêtre ferment sans question, donc sans relevé de fin. Une mise à jour déjà lancée n'est jamais retenue.
- Web : fermer l'onglet ou recharger la page affiche l'avertissement du navigateur, sans texte propre à ActoGraph et sans relevé de fin. Certains navigateurs, surtout sur téléphone, ne l'affichent pas.
- Non couvert : recharger la fenêtre de bureau au clavier.

**Faire une copie** (`saveAsObservation` de `use-chronicle-actions`) enregistre d'abord les saisies en attente de la chronique ouverte, puis utilise `exportService.saveAsObservation(observation, newName)` pour la copier dans Mes chroniques et ouvrir la copie. Pour obtenir un fichier sur le disque, utiliser **Exporter**. Pour une chronique vidéo, l'application tente de copier la vidéo à côté du fichier source et met à jour le chemin de la copie si l'opération aboutit.

## Import

Depuis Mes chroniques, sélectionner `.jchronic` ou `.chronic`. Le bridge Electron lit le JSON en texte, et le `.chronic` binaire via `readFileBinary` sans conversion UTF-8 destructrice. Le service crée un `File` et l'envoie à `POST /observations/import` en multipart, champ `file` :

```typescript
import { importService } from '@services/observations/import.service';

const observation = await importService.importFromFile(filePath);
```

L'API détecte le format, parse et normalise la chronique, puis crée observation, protocole et relevés avec de nouveaux IDs, dans une seule transaction : un import refusé ne laisse rien. Un relevé sans date lisible fait refuser le fichier, avec le nom du relevé. L'import se fait pour l'utilisateur local connecté. Le frontend recharge l'observation importée.

Pour le format V1, le parser partagé se trouve dans `packages/core/src/import/chronic-v1/`. Les clés techniques provenant du fichier sont transformées en éléments du protocole et relevés V3. Ne pas présenter le format V1 comme du JSON, ni tenter une lecture texte de son contenu binaire. Il note l'heure affichée par l'horloge, sans fuseau : l'interface envoie celui de l'utilisateur dans le paramètre `timeZone` de la requête, car le serveur web tourne en UTC. Les durées du chronomètre se lisent sans fuseau.

La route HTTP et le traitement d'import acceptent un `File` fourni par un client web. `importService.importFromFile` utilise les dialogues et la lecture native d'Electron.

## Fusionner deux chroniques

Ouvrir une chronique pour accéder à **Fusionner** dans le tiroir. Sélectionner deux chroniques distinctes, puis saisir un nom et, si nécessaire, une description. La fusion crée une troisième chronique et laisse les sources intactes. L'API lit les relevés déjà persistés et réunit les éléments de protocole compatibles, ou indique les observables dont le type ou les catégories empêchent le rapprochement. Un refus laisse la boîte de dialogue ouverte avec les sélections et le nom saisi.

**Séances.** Chaque source est d'abord [corrigée](reading.md#correction-automatique) séparément, puis ses séances sont ajoutées au résultat avec leur Début et leur Fin. Deux séances qui se chevauchent n'en font qu'une, du premier Début à la dernière Fin. Le temps entre deux séances compte dans les [statistiques](statistics.md#règles-de-calcul), sauf réglage contraire.

**Chronomètre.** Deux chronomètres partent du même zéro : la seconde chronique choisie est placée juste après la fin de la première, annotations comprises. Deux observations de la même vidéo font exception : leurs temps se correspondent déjà, ils sont gardés, ainsi que le lien vers la vidéo.

**Type et réglages.** Le résultat garde le mode, le type quand les deux sources ont le même, et les groupes de catégories des deux. Un réglage identique dans les deux sources est repris, sinon il revient à la valeur par défaut du type. Le fuseau est celui de la première source qui en a un. L'accord d'ajustement, les relevés d'origine et la période affichée ne sont pas repris.

**Refus.** La fusion est refusée, avec une explication, entre une chronique en dates et une chronique au chronomètre, ou quand une saisie manuelle qui exige un relevé de fin n'en a pas.

Une chronique fusionnée avec la version 3.1.3 a perdu le Début et la Fin de sa seconde séance : refaire la fusion depuis les originales.

## Échanger des relevés ou un protocole

Ouvrir la chronique cible, puis utiliser **Importer** ou **Exporter** dans le panneau Relevés ou sur la page Protocole. Les formats CSV et XLSX utilisent les mêmes colonnes. Pour préparer un fichier externe, partir d'un export du type voulu. Choisir la feuille à lire si le classeur en contient plusieurs. L'import Excel attend des cellules de texte, numériques ou booléennes et refuse les formules ainsi que les cellules de date natives.

1. Sélectionner le fichier et vérifier dans l'aperçu le nombre d'éléments entrants, ajoutés et supprimés, ainsi que les diagnostics.
2. Garder **Ajouter** pour compléter les données existantes, ou choisir **Remplacer** pour remplacer les relevés ou le protocole de la chronique cible. L'import d'un protocole conserve tous les relevés et leurs libellés.
3. Cliquer sur **Importer** et, pour un remplacement, confirmer la création d'une sauvegarde complète. Cette copie est une chronique récupérable depuis Mes chroniques. Si les données ont changé depuis l'aperçu, rouvrir l'import et vérifier les nouveaux totaux.

L'import est bloqué pendant une session démarrée, y compris en pause. Pour une chronique captée en direct, un dernier START sans STOP peut aussi bloquer l'aperçu après réouverture. En saisie manuelle, les marqueurs START et STOP ne bloquent pas l'import. Les avertissements de correspondance avec le protocole et les doublons potentiels laissent les données importables.

Les contrats des fichiers sont détaillés dans [relevés](reading.md#échange-csv-et-excel) et [protocoles](protocol.md#échange-csv-et-excel). L'API `/observations/:id/exchange` fournit l'instantané en GET et les actions POST `/preview`, `/apply` et `/legacy-protocol`.

## Autosave et récupération

`use-autosave` détecte les changements de la chronique ouverte et vérifie la sauvegarde à l'ouverture, puis toutes les **10 minutes**. Il appelle l'export API pour obtenir les données persistées récentes, puis écrit un fichier `autosave_<id>_<nom>_<timestamp>.jchronic` dans le dossier autosave exposé par Electron.

- Au maximum **20** fichiers sont conservés après sauvegarde.
- Au démarrage, le nettoyage supprime les fichiers de plus de **7 jours**.
- Le sélecteur de récupération permet de choisir un fichier à restaurer via le parcours d'import.
- L'export manuel peut nettoyer les autosaves de la chronique correspondante.

L'autosave de fichier complète la persistance SQLite ; une édition encore non synchronisée avec l'API doit d'abord terminer sa synchronisation.

## Cloud

La connexion actograph.io est distincte du JWT local. `use-cloud` et `actographCloudService` gèrent la liste distante, l'envoi et la récupération des chroniques via les actions explicites de l'interface. Les données locales restent utilisables hors ligne. Voir [authentification cloud](authentification.md#cloud-actographio) et [parcours bureau](desktop.md).

## Sources et dépannage

- Export : `api/src/core/observations/services/observation/export.ts` et `front/src/services/observations/export.service.ts`.
- Import : `api/src/core/observations/services/observation/import/` et `front/src/services/observations/import.service.ts`.
- Fusion : `api/src/core/observations/services/observation/index.service.ts`, avec `merge-readings.ts` (séances), `merge-chronicle-settings.ts` (type, réglages, refus), `merge-protocol-items.ts` et `merge-annotations.ts` dans le même dossier.
- CSV et Excel : `packages/core/src/exchange/`, `api/src/core/observations/services/exchange.service.ts` et `front/src/services/observations/tabular-exchange.service.ts`.
- Actions : `front/src/composables/use-chronicle-actions/`.
- Autosave : `front/src/composables/use-autosave/` et `front/src/services/observations/autosave.service.ts`.

Si un import échoue, contrôler le format et la réponse API avant de modifier le fichier. Si le graphe est vide après import, vérifier le protocole, les relevés et la correspondance des noms. Une vidéo absente ne signifie pas que les relevés sont perdus. Un échec de dialogue ou de lecture native doit être diagnostiqué côté Electron, un rejet de données côté API.
