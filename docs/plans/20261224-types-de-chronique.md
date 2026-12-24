# Parcours comme type de chronique

| | |
|---|---|
| Date | 24 décembre 2026, plan validé |
| Branche | `feat/types-de-chronique`, tirée de `main` (`b1313cd`) |
| Remplace | Les règles de préférence d'écran du [plan Atelier du 23 décembre](20261223-atelier-parcours-Sylvain-Meylan.md) |
| Référence à jour | [Types de chronique](../features/types-de-chronique.md) |

## Contexte

Il n'existait pas de notion de type : ce que l'on appelait ainsi était la combinaison de la base de temps (`mode`), de la saisie (`meta.entryMode`) et de la vidéo jointe (`videoPath`). Parcours n'était qu'un modèle de départ avec une préférence d'écran (`meta.interface`). Le type n'était affiché nulle part, et les conversions existantes avaient chacune leurs règles.

## Approche

- **Un registre des types** dans `@actograph/core`, une seule fonction qui dit le type d'une chronique, une seule qui calcule une conversion. Le reste du code ne compare jamais un identifiant de type.
- **Type et interface sont séparés.** Le type (`meta.chronicleType`) dit ce qu'est la chronique ; l'interface (`meta.interface` : `atelier` ou `full`) dit sur quel écran on la travaille, et n'a d'effet que si le type la propose.
- **Les faits restent la vérité** : le type déclaré n'est retenu que s'il est compatible avec eux, sinon il est déduit. Pas de migration.
- **`meta` plutôt que `mode` ou une colonne** : la production 3.1.3 efface un `mode` inconnu et conserve les clés inconnues de `meta`.

## Types

| Type | Base de temps | Saisie | Vidéo | Interfaces |
|---|---|---|---|---|
| En direct | dates | en direct | non | complète |
| Chronomètre | durées | en direct | non | complète |
| Vidéo | durées | en direct | oui | complète |
| Saisie manuelle | dates ou durées | manuelle | indifférente | complète |
| Parcours | dates | manuelle | non | Atelier (défaut), complète |

## Règles de conversion

Par axe ; une conversion est possible si chaque axe qui change l'autorise. Protocole, relevés et réglages existants ne sont jamais modifiés.

| Axe | Condition |
|---|---|
| Dates ↔ durées | aucun relevé, aucune vidéo |
| En direct ↔ manuelle | aucun enregistrement en cours |
| Ajout d'une vidéo | avant le démarrage ; sans retour |
| Retrait d'une vidéo | impossible |

## Compatibilité

- Production 3.1.3 : un fichier passé par son import et son export garde `chronicleType` et `interface`.
- Versions de test 3.1.12 et 3.1.13 : `meta.interface = 'parcours'` est lu comme Parcours en saisie manuelle, en dates et sans vidéo ; sinon le type est déduit.
- Mobile : `meta` conservé, type non affiché.
- Aucune migration de base, aucun changement du format `.jchronic`.

## Décisions

- L'Atelier est réservé à Parcours pour ce lot. L'ouvrir à d'autres types reste possible plus tard (une ligne du registre).
- Aucun changement du comportement de la molette de la souris sur les graphes.
- La réglette de temps à deux poignées reste sur tous les graphes.

## Lots

| Lot | Contenu | État à la rédaction |
|---|---|---|
| 1 | Registre, résolution, conversions et valeurs de départ dans `@actograph/core` | réalisé |
| 2 | Interface et menu branchés sur le type, gardes de test | réalisé |
| 3 | Dialogue de création à menu unique | réalisé |
| 4 | Puce de type et libellés | réalisé |
| 5 | Dialogue de conversion ; bascule Calendrier / Chronomètre et « Attacher une vidéo » rebranchés | réalisé |
| 6 | Lectures directes de `meta.entryMode` remplacées par l'accesseur de core | à faire |
| 7 | Passage par le code 3.1.3, exemple Parcours, documentation ; tests de bout en bout des conversions | réalisé, hors tests de bout en bout |
| 8 | Revue, contrôles, fusion et version de test | à faire |

Hors périmètre : convertir des relevés datés en durées ou l'inverse, retirer une vidéo, afficher le type sur mobile, valider les conversions côté serveur.
