# Historique des versions

Ce dossier contient **un fichier par version** d’ActoGraph (bureau, bureau de test, web, mobile) : `X.Y.Z.json`. Chaque fichier explique, en français et en anglais, ce que la version apporte à une personne qui utilise le logiciel.

Ces fichiers servent à quatre endroits :

- dans l’application, quand une mise à jour est proposée : l’utilisateur lit ce qu’elle apporte avant de la télécharger ;
- dans l’application, sous « Historique des versions » : chaque application ne montre que les versions de sa propre cible ;
- sur le site actograph.io, page « Historique des versions » (bureau et web de production) ;
- sur GitHub, comme texte de la release publique.

**Sans fichier pour la version, la publication est refusée.** La procédure complète est dans [docs/deployment.md](../docs/deployment.md#changelog-obligatoire).

## Format

```json
{
  "version": "3.1.15",
  "date": "2026-12-24",
  "targets": ["desktop-test"],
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
| `targets` | Les cibles où la version est publiée, celles de son tag : `desktop` (bureau diffusé à tous), `desktop-test` (ActoGraph Test), `web` (application web), `mobile` (Android et iOS). Au moins une, sans doublon. |
| `title` | Le thème de la version en quelques mots, sans numéro ni point final. 80 caractères au plus. |
| `summary` | Les grandes nouveautés : 1 à 6 phrases, 240 caractères au plus chacune. C’est ce qu’on lit d’abord. |
| `details` | Le détail, rangé en `added` (nouveautés), `improved` (améliorations) et `fixed` (corrections). Chaque rubrique est facultative ; 30 éléments de 320 caractères au plus. |

Chaque texte est une ligne de texte brut : pas de retour à la ligne, pas de Markdown, pas de HTML. Le fichier est en UTF-8 sans BOM ; un emoji compte pour deux caractères. Aucun autre champ n’est accepté. Le format est défini et vérifié dans [`packages/core/src/changelog`](../packages/core/src/changelog).

## Cibles : qui voit quoi

`targets` reprend les cibles du tag de publication : `v3.1.16_desktop-test` donne `["desktop-test"]`, `v3.2.0_desktop_web` donne `["desktop", "web"]`. Les tags `android` et `ios` comptent pour `mobile`. **Chaque application ne montre que les versions de sa propre cible.**

| Où | Versions montrées |
|---|---|
| ActoGraph Test | `desktop-test` |
| Application de bureau diffusée à tous | `desktop` |
| Application web | `web` |
| Site actograph.io | `desktop` et `web`, avec la mention « Bureau » ou « Web » |

Les versions `mobile` ne sont montrées nulle part pour l’instant.

- **Un tag est refusé si l’entrée ne liste pas toutes ses cibles.**
- Un même numéro publié en deux fois (le bureau, puis le web) garde un seul fichier : ajouter la cible à `targets`, sur `main`, avant le second tag.
- Chaque public ne lit que ses propres entrées. L’entrée d’une version `desktop` doit donc **reprendre tout ce qui a changé depuis la version `desktop` précédente**, en regroupant les entrées de test intermédiaires. De même pour `web`.
- Pour la même raison, promouvoir une version de test demande un nouveau numéro, avec sa propre entrée : ne pas ajouter `desktop` à une entrée écrite pour ActoGraph Test.
- Un tag seulement mobile peut se passer d’entrée. Si le fichier de son numéro existe, il doit lister `mobile`.
- Le site affiche une version `web` dès que son entrée arrive sur `main` : la commiter juste avant le tag web.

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
bash scripts/changelog.sh check 3.1.16 desktop-test   # les cibles à publier
bash scripts/changelog.sh check-tag v3.1.16_desktop-test
cd packages/core && yarn test changelog          # contrôle strict de tous les fichiers
```
