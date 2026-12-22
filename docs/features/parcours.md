# Profil Parcours

Le profil Parcours sert à raconter un parcours sur plusieurs années (emplois, formations, lieux de vie) sous forme de frises datées. Ce n'est pas un type de chronique à part : c'est une étiquette, `observation.meta.profile = 'parcours'`, posée sur une chronique calendaire en saisie manuelle. Le moteur du graphe et les statistiques ne lisent jamais cette étiquette. Ils ne connaissent que les options générales que le profil a réglées, et que toute chronique peut régler elle-même (voir [Options générales du graphe](../graph.md#options-générales-du-graphe)).

## Ce que le profil règle

Le préréglage est décrit dans `packages/core/src/utils/observation-profiles.ts`. Sur la chronique, il écrit :

| Clé de `meta` | Valeur | Effet |
|---|---|---|
| `entryMode` | `manual` | Saisie manuelle par dates, sans enregistrement en direct |
| `timeDisplayFormat` | `dateOnly` | Relevés saisis et affichés en dates seules, enregistrés à midi |
| `graphAxisUnit` | `year` | Graduations au 1er janvier |
| `graphFriezeLabels` | `auto` | Nom de l'état dans la frise, ou déporté s'il n'y tient pas |
| `graphFriezeHeight` | `26` | Frises plus basses |
| `readingsView` | `ranges` | La liste des relevés s'ouvre sur la vue Plages |
| `readingBounds` | `readings` | L'axe part du premier relevé, l'état ouvert va jusqu'à la fin de l'axe |

Une nouvelle catégorie continue créée dans la chronique reçoit une frise (`displayMode = frieze`) et une fin explicite (`meta.explicitEnd = true`). Une nouvelle catégorie ou un nouvel observable reçoit une couleur distincte de la palette par défaut, sans jamais modifier une couleur existante. Le profil change aussi quelques libellés par `useChronicleVocabulary` : groupe devient « grande catégorie », catégorie devient « sous-catégorie », état devient « plage ».

## Créer une chronique Parcours

Dans **Nouvelle chronique**, l'entrée **Saisie manuelle** propose le modèle « Chronique classique » ou « Parcours (frise sur plusieurs années) ». Parcours impose le mode calendrier et écrit le préréglage dès la création. L'accueil propose aussi de copier la chronique d'exemple Parcours, un parcours fictif de 2009 à 2024 ; ses dates et son fuseau sont conservés à la copie.

## Appliquer le modèle à une chronique existante

Le menu **Modèle** de la page Protocole propose « Appliquer le modèle Parcours » pour une chronique calendaire sans profil. Le dialogue explique d'abord les changements, en commençant par le passage en saisie manuelle par dates, puis demande, pour chaque catégorie continue sans fin explicite, ce qui terminera ses plages : un nouveau bouton « Fin », un observable existant (par exemple un observable blanc qui servait à terminer un bandeau, renommé « Fin · <catégorie> » avec ses relevés) ou aucune fin explicite.

L'application (`POST /observations/protocols/apply-profile`) se fait en une transaction. Elle écrit le préréglage dans la `meta` de la chronique, passe en frise les catégories continues tracées en mode normal et crée ou désigne les observables de fin. Rien n'est supprimé. Les valeurs que le préréglage remplace sont gardées dans `meta.profilePrevious` (une clé qui n'existait pas y est notée `null`). L'application est refusée pendant un enregistrement en direct, côté API comme côté interface.

## Retirer le modèle

« Retirer le modèle Parcours » (`POST /observations/protocols/remove-profile`) rétablit en une transaction les valeurs sauvegardées dans `meta.profilePrevious`, retire les clés qui n'existaient pas avant, puis supprime la sauvegarde. Pour une chronique créée directement en Parcours, sans sauvegarde, seul le profil est remis à vide et les réglages restent tels quels. Dans les deux cas, les changements de protocole ne sont pas annulés : les catégories passées en frise et les observables de fin restent, et le dialogue de retrait le dit.
