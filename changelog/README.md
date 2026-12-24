# Historique des versions

Ce dossier contient **un fichier par version** d’ActoGraph (bureau et web) : `X.Y.Z.json`. Chaque fichier explique, en français et en anglais, ce que la version apporte à une personne qui utilise le logiciel.

Ces fichiers servent à quatre endroits :

- dans l’application, quand une mise à jour est proposée : l’utilisateur lit ce qu’elle apporte avant de la télécharger ;
- dans l’application, sous « Historique des versions » ;
- sur le site actograph.io, page « Historique des versions » ;
- sur GitHub, comme texte de la release publique.

**Sans fichier pour la version, la publication est refusée.** La procédure complète est dans [docs/deployment.md](../docs/deployment.md#changelog-obligatoire).

## Format

```json
{
  "version": "3.1.15",
  "date": "2026-12-24",
  "channel": "test",
  "fr": {
    "title": "Ajuster et annoter sur le graphe",
    "summary": [
      "Corrigez un relevé directement sur le graphe avec le nouvel outil Ajuster."
    ],
    "details": {
      "added": ["…"],
      "improved": ["…"],
      "fixed": ["…"]
    }
  },
  "en": { "title": "…", "summary": ["…"], "details": {} }
}
```

| Champ | Règle |
|---|---|
| `version` | Le numéro `X.Y.Z` du tag, identique au nom du fichier. |
| `date` | Le jour de la publication, `AAAA-MM-JJ`. |
| `channel` | `test` pour une version réservée à ActoGraph Test, `stable` pour une version diffusée à tous (bureau stable, web). |
| `title` | Le thème de la version en quelques mots, sans numéro ni point final. 80 caractères au plus. |
| `summary` | Les grandes nouveautés : 1 à 6 phrases, 240 caractères au plus chacune. C’est ce qu’on lit d’abord. |
| `details` | Le détail, rangé en `added` (nouveautés), `improved` (améliorations) et `fixed` (corrections). Chaque rubrique est facultative ; 30 éléments de 320 caractères au plus. |

Chaque texte est une ligne de texte brut : pas de retour à la ligne, pas de Markdown, pas de HTML. Le fichier est en UTF-8 sans BOM ; un emoji compte pour deux caractères. Aucun autre champ n’est accepté. Le format est défini et vérifié dans [`packages/core/src/changelog`](../packages/core/src/changelog).

## Versions de test et versions stables

- Une version **de test** (`channel: "test"`) n’apparaît que dans ActoGraph Test.
- Une version **stable** (`channel: "stable"`) apparaît partout : application stable, application web, ActoGraph Test et site.
- Les utilisateurs de la version stable ne voient jamais les entrées de test. L’entrée d’une version stable doit donc **reprendre tout ce qui a changé depuis la version stable précédente**, en regroupant les entrées de test intermédiaires.
- Un tag qui livre le bureau stable ou le web exige une entrée `stable`. Promouvoir une version de test en version stable demande donc un nouveau numéro, avec sa propre entrée.

## Écrire pour les utilisateurs

Le lecteur observe et analyse des activités ; il n’est pas développeur.

- Dire **ce que la personne peut faire** ou ce qui change pour elle, avec les mots de l’interface (chronique, relevé, protocole, graphe, Atelier).
- Une idée par phrase. Des phrases complètes, courtes, au présent.
- Le résumé donne les grandes nouveautés ; le détail peut être plus précis, sans devenir technique.
- Ne pas citer de nom de fichier, de fonction, de numéro de ticket ou de PR. Ne pas mentionner ce qui ne se voit pas (refactorisation, tests, dépendances), sauf si cela corrige un problème que l’utilisateur pouvait rencontrer.
- Une correction se décrit par le problème tel qu’il était vécu : « Le graphe ne se fige plus quand… ».
- L’anglais dit la même chose que le français, dans le même ordre.
- Typographie française : apostrophes courbes (’) et guillemets « ».

## Vérifier

```bash
bash scripts/changelog.sh check 3.1.16 test     # ou stable
cd packages/core && yarn test changelog          # contrôle strict de tous les fichiers
```
