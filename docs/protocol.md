# Protocoles

Ce guide décrit le code de `main`. Ce qui n’est pas encore dans la version officielle 3.1.3 est signalé dans la [page produit](product.md#ce-qui-est-disponible-ce-qui-est-en-test).

Un protocole est associé à une observation et organise des catégories contenant des observables. Il guide les boutons de collecte, le graphe et les statistiques.

## Contrat de données

Les types frontend vivent dans `front/src/services/observations/interface.ts` ; les types partagés dans `packages/core/src/`. Le backend persiste `Protocol.items` comme une **chaîne JSON**. Le frontend l'hydrate en `_items` pour l'édition et la réactivité.

```typescript
interface ProtocolItem {
  id: string;                      // UUID local au protocole
  name: string;
  description?: string;
  type: 'category' | 'observable';
  action?: 'continuous' | 'discrete';
  order?: number;
  children?: ProtocolItem[];        // Observables d'une catégorie
  graphPreferences?: IGraphPreferences;
  meta?: Record<string, unknown>;   // group, explicitEnd, role, position…
}
```

`Continuous` désigne un observable continu ; `Discrete` un événement ponctuel. Les préférences graphiques comprennent couleur, épaisseur, motif, visibilité et modes `normal`, `background` ou `frieze`, avec héritage depuis la catégorie. Elles font partie du protocole et sont transportées lors des copies et exports.

## Groupes, fin explicite et nouveaux éléments

Ces options sont générales : une chronique qui ne les utilise pas garde son protocole et son rendu habituels.

**Groupes de catégories.** Une catégorie porte son groupe dans `meta.group`. La liste ordonnée des groupes, avec l'affichage de leur titre, vit dans la chronique (`observation.meta.categoryGroups`), ce qui permet de régler l'ordre sans toucher au protocole. La page Protocole affiche les catégories par groupe (sans groupe d'abord), propose un champ « Groupe » (choix ou création) dans les fenêtres de catégorie et permet de renommer et de réordonner les groupes. Le renommage passe par `POST /category-groups/rename`, qui met à jour en une transaction les catégories, les cibles d'arrière-plan (`graphPreferences.supportGroupName`) et la liste de la chronique ; un nom déjà pris fusionne les deux groupes. Le graphe et les statistiques par groupe suivent cet ordre.

**Fin explicite.** Une catégorie continue peut recevoir `meta.explicitEnd = true`. L'API crée alors l'observable réservé « Fin · <catégorie> » (`meta.role = 'stateEnd'`), dont le nom est unique dans le protocole (suffixé en cas de collision). Un relevé désigne un observable par son nom : quand la catégorie est renommée, l'observable de fin et ses relevés sont renommés dans la même transaction, après synchronisation des relevés locaux en attente. L'observable de fin ne peut être ni supprimé, ni renommé, ni déplacé seul, et la page Protocole ne le liste pas. La saisie le présente comme un bouton « Fin ». Une catégorie ponctuelle ne peut pas avoir de fin explicite, ni à la création ni à la modification.

**Observable de fin.** Désactiver la fin explicite retire l'observable de fin s'il n'a aucun relevé. Ses relevés sont comptés dans la transaction, sous le verrou de la chronique : s'il en a, il est conservé et ses relevés continuent de terminer les états. La fenêtre de la catégorie le signale alors. Une fois ces relevés supprimés, enregistrer de nouveau la catégorie le retire, car le front renvoie `explicitEnd: false` tant qu'un observable de fin subsiste.

**Cohérence à la création.** `POST /item` applique à une nouvelle catégorie les règles de la mise à jour des préférences : modes d'affichage permis selon l'action (trait vertical pour une catégorie ponctuelle seulement ; arrière-plan et frise pour une continue), cible d'arrière-plan ou de trait vertical existante et éligible, sinon retirée.

**Réglages des nouvelles catégories.** `observation.meta.newCategoryDefaults` (`{ explicitEnd, displayMode }`, `displayMode` valant `normal` ou `frieze`) donne ses valeurs de départ à une nouvelle catégorie continue. Une clé absente ou invalide ne change rien, et un choix fait à la création l'emporte toujours. Le [type Parcours](features/parcours.md) écrit cette option.

**Couleurs des nouveaux éléments.** Dans toute chronique, une nouvelle catégorie ou un nouvel observable sans couleur reçoit une couleur de la palette par défaut encore absente du protocole (`getNewItemColor` dans `core`), sur ordinateur comme sur mobile. Les couleurs existantes ne changent jamais et l'observable de fin n'en reçoit pas.

## Création et copie

La création de l'observation initialise son protocole côté backend. Le service frontend `protocolService` n'expose pas de méthode `create()` autonome. Pour copier un protocole existant, il expose :

```typescript
await protocolService.cloneProtocol(sourceObservationId, targetObservationId);
```

La source et la cible doivent être différentes et accessibles à l'utilisateur. Les sélecteurs de copie ne proposent que des sources contenant au moins une catégorie. Le clonage crée un nouvel enregistrement de protocole et conserve les UUID de ses items ainsi que leurs préférences graphiques et références internes.

## Échange CSV et Excel

Sur la page **Protocole**, utiliser **Exporter** pour obtenir les catégories,
leurs observables, leur ordre et leurs préférences graphiques en CSV ou Excel
(`.xlsx`). **Importer** accepte les mêmes formats. Il peut aussi extraire le
protocole d'un fichier binaire ActoGraph V1 (`.chronic`, 20 Mio maximum).
Pour importer cette chronique complète, passer par **Mes chroniques**.

Pour préparer un tableau externe, les colonnes requises sont `id`,
`parent_id`, `type` et `name`. Donner à chaque catégorie et à chaque
observable une référence unique dans le fichier. Laisser `parent_id` vide pour
une catégorie et y indiquer l'`id` de la catégorie pour chaque observable.
Utiliser les types `category` et `observable` et renseigner l'action de chaque
observable avec `continuous` ou `discrete`. Pour les colonnes facultatives
et les références graphiques, partir d'un export.

- **Ajouter** complète le protocole. Une correspondance unique de type et de
  nom exacts dans le même parent conserve l'élément existant. Les homonymes
  du fichier peuvent subsister comme éléments distincts, avec un avertissement.
- **Remplacer** applique le protocole importé après confirmation et crée une
  copie de sauvegarde. Lorsque la correspondance est unique, les préférences
  graphiques de l'élément local restent prioritaires, y compris son héritage.

Les relevés, leurs libellés, leur ordre et leurs horodatages sont conservés.
Après import, le panneau Relevés permet de retrouver les relevés sans
correspondance. Le graphe et les statistiques signalent les correspondances
manquantes ou ambiguës. Voir [aperçu et confirmation](chronic.md#échanger-des-relevés-ou-un-protocole).

## Ajouter et éditer

Dans l'UI, les catégories peuvent être ajoutées sur place. Le bouton d'une catégorie ouvre à la demande le champ d'ajout d'observable. Les événements clavier de ces champs sont isolés des raccourcis de collecte. Les modales permettent l'édition détaillée.

Exemples du service frontend actuel :

```typescript
import {
  protocolService,
  ProtocolItemActionEnum,
  ProtocolItemTypeEnum,
} from '@services/observations/protocol.service';

const category = await protocolService.addCategory({
  protocolId: 1,
  name: 'Activité',
  order: 0,
});

const observable = await protocolService.addObservable({
  protocolId: 1,
  parentId: category.id,
  name: 'Lecture',
  action: ProtocolItemActionEnum.Continuous,
  order: 0,
});

await protocolService.editItem({
  id: observable.id,
  protocolId: 1,
  type: ProtocolItemTypeEnum.Observable,
  description: 'Lecture individuelle',
});
```

La logique d'édition de la page Protocole (ajout en ligne, flèches et glisser, changement de catégorie, duplication, groupes et leur persistance dans `observation.meta.categoryGroups`) est dans le composable partagé `front/src/composables/use-protocol-editing/` (`useProtocolEditing`), sans état d'écran : par défaut il édite la copie partagée du protocole ; un écran peut lui donner sa propre vue (`protocol`, `categories`) et rafraîchir son affichage dans `onChanged`. La page garde l'affichage (arbre, champs en ligne, fenêtres, glisser).

Dans une page frontend, importer ce service via `@services/observations/protocol.service`. `addCategory` et `addObservable` prennent des DTO **sans `type`** ; le service ajoute ce champ au payload HTTP. Chaque observable appartient à une catégorie (`parentId`).

Les relevés DATA identifient l'observable par **son nom**, pas par son UUID. `isObservableNameInUse` empêche les doublons de nom dans l'éditeur. Un nom d'observable ne peut pas commencer par « # », lu comme un commentaire et ignoré par les statistiques (`isReservedObservableName`). Lors d'un renommage ou d'une modification de description, `EditObservableModal` met aussi à jour les relevés correspondants si le nom précédent permet une correspondance non ambiguë. Les fichiers anciens contenant des homonymes ne permettent pas cette cascade fiable.

## Réordonner, déplacer et supprimer

Le glisser-déposer réordonne catégories et observables via les valeurs `order`. `moveObservableToCategory` supprime l'item source puis le recrée dans la catégorie cible, en préservant son nom, sa description, son action et ses préférences graphiques. Son UUID change ; ne pas supposer une identité stable après ce déplacement.

```typescript
await protocolService.deleteItem(observable.id, 1);
```

La suppression d'un item du protocole ne doit pas être confondue avec la suppression des relevés : ceux-ci portent des noms et peuvent rester présents après une modification du protocole. Vérifier les relevés et les avertissements avant l'analyse.

## Récupération et préférences

```typescript
const protocol = await protocolService.findOneFromObservationId(1);
const categories = protocol._items ?? [];

await protocolService.updateItemGraphPreferences(1, category.id, {
  color: '#336699',
  strokeWidth: 2,
});
```

`findOneFromObservationId` hydrate `_items` et revient à un tableau vide si le JSON n'est pas lisible. `getItemGraphPreferences` lit les valeurs propres d'un item ; `getObservableGraphPreferencesWithInheritance` calcule les valeurs héritées. Voir [graphiques](graph.md) et [moteur v2](graph-engine-v2.md).

## Routes API

Les routes sont sous `/observations/protocols`, protégées par JWT et les contrôles d'accès au propriétaire de l'observation.

| Méthode | Route relative | Usage |
|---|---|---|
| GET | `/paginate` | Liste paginée |
| GET | `/from-observation/:observationId` | Protocole d'une observation |
| POST | `/clone` | `{ sourceObservationId, targetObservationId }` |
| POST | `/item` | Ajout avec `protocolId`, `type`, nom et parent si observable ; mêmes règles de cohérence que la mise à jour |
| PATCH | `/item/:id` | Modification d'un item |
| DELETE | `/item/:protocolId/:itemId` | Suppression d'un item |
| GET / PATCH | `/item/:protocolId/:itemId/graph-preferences` | Lecture / mise à jour des préférences |
| GET | `/observable/:protocolId/:observableId/graph-preferences-with-inheritance` | Préférences héritées |
| POST | `/category-groups/rename` | `{ protocolId, from, to }`, renommage ou fusion d'un groupe |

Le contrat exact des DTO et des validations est dans `api/src/core/observations/controllers/protocol.controller.ts`, les traitements dans `services/protocol/` et le client dans `front/src/services/observations/protocol.service.ts`.

## Dépannage

- Si l'arbre est vide, vérifier `items`, son parsing vers `_items` et l'observation active.
- Si un ajout est refusé, vérifier le nom, la catégorie parente et le `protocolId`, puis la réponse HTTP.
- Si des relevés semblent associés à plusieurs observables, rechercher des homonymes hérités d'un ancien fichier.
- Après modification des types partagés, reconstruire core pour l'API ; voir [monorepo](monorepo-build.md).
