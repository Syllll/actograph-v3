# ActoGraph : le produit

ActoGraph sert à observer une activité humaine et à l'analyser : on prépare une grille d'observation, on relève ce qui se passe en direct, sur une vidéo ou d'après des notes, puis on obtient un graphe d'activité et des statistiques. Il s'adresse aux ergonomes, aux chercheurs, aux enseignants et aux étudiants.

Cette page décrit les fonctionnalités de `main`. La version officielle du bureau et du web est la **3.11.0** du 31 décembre 2026. Le logiciel de bureau se télécharge sur [actograph.io](https://actograph.io/fr/download).

- [Les mots du produit](#les-mots-du-produit)
- [Les types de chronique](#les-types-de-chronique)
- [Les fonctionnalités, écran par écran](#les-fonctionnalités-écran-par-écran)
- [Les applications](#les-applications)
- [Accès étudiant et licences](#accès-étudiant-et-licences)
- [Ce qui est disponible, ce qui est en test](#ce-qui-est-disponible-ce-qui-est-en-test)
- [Limites à connaître](#limites-à-connaître)

## Les mots du produit

| Mot | Sens |
|---|---|
| **Chronique** | Une observation complète : son protocole, ses relevés et son graphe. Elle s'exporte en un seul fichier, `.jchronic`. |
| **Projet** | Ensemble de chroniques réunies pour être vues l’une sous l’autre, ou rangées en groupes pour être comparées, par exemple avant et après un changement, ou deux lieux. Une chronique peut appartenir à plusieurs projets. Les [projets](features/projets.md) sont disponibles sur le bureau et le web. |
| **Protocole** | La grille d'observation : des catégories (Posture, Lieu…) qui contiennent des observables (Debout, Penché…). |
| **Catégorie continue** | Un état en cours à la fois, jusqu'au suivant : une posture, un lieu. |
| **Catégorie ponctuelle** | Un événement sans durée : un appel, une alarme. |
| **Relevé** | Un observable à un instant donné. Début, pause et fin sont aussi des relevés. |
| **Graphe d'activité** | Les relevés dessinés sur un axe du temps. |

## Les types de chronique

| Type | Pour quoi faire | Temps |
|---|---|---|
| **En direct** | Observer sur place | Dates et heures réelles |
| **Chronomètre** | Observer en durées, sans heure réelle | Temps écoulé |
| **Vidéo** | Coder une séquence filmée, autant de passages que nécessaire | Temps de la vidéo |
| **Saisie manuelle** | Reporter des notes prises sur papier, sans enregistrement | Dates ou durées, au choix |
| **Parcours** | Raconter plusieurs années (emplois, formations, lieux de vie) en frises datées | Dates, sans heures |

Le type s'affiche partout par une puce de couleur, et une chronique peut en changer : l'application annonce ce qui va changer et refuse ce qui ferait perdre des données. Une chronique saisie à la main (Saisie manuelle, Parcours) qui a des relevés ne passe pas à l'enregistrement en direct : ce changement reste possible sur une chronique vide. Règles : [types de chronique](features/types-de-chronique.md).

## Les fonctionnalités, écran par écran

### Mes chroniques

- Créer une chronique, avec un protocole vide ou copié d'une autre chronique.
- Retrouver, ouvrir, copier, supprimer ses chroniques. L'accueil mêle projets et chroniques, du plus récent au plus ancien.
- **Faire une copie** d'une chronique pour la modifier sans toucher à l'original : bouton sur la chronique active, bandeau en haut de ses pages, menu de gauche, et menu « ⋮ » de chaque chronique de la liste, même fermée. La copie s'ouvre aussitôt.
- Quitter une chronique pendant un enregistrement (en ouvrir, créer, importer ou copier une, fermer, se déconnecter) : ActoGraph demande s'il peut terminer la séance, puis pose le relevé de fin. Même question en fermant l'application de bureau ou en installant une mise à jour ; sur le web, c'est l'avertissement du navigateur, sans relevé de fin.
- Découvrir le logiciel avec un exemple intégré : « Faire le café », et « Parcours ». Un exemple s'ouvre toujours dans une nouvelle copie, modifiable : l'exemple d'origine ne change jamais.
- Importer un fichier `.jchronic`, ou `.chronic` d'ActoGraph V1.
- Fusionner deux chroniques en une troisième, sans toucher aux originales. Chaque séance garde son début et sa fin, et deux chronomètres sont mis bout à bout.
- Récupérer une sauvegarde automatique.

Détails : [chroniques et fichiers](chronic.md).

Le nom complet de la chronique ouverte, son type et « Faire une copie » restent affichés en haut de toutes ses pages : Protocole, Observation, Graphe, Statistiques et Atelier. Une fenêtre détachée porte ce nom dans son titre.

### Projets de comparaison

**Nouveau projet** réunit des chroniques du bureau ou d’un même compte web, y compris en accès étudiant. Les choix du projet ne changent ni les relevés ni les protocoles d’origine. La création demande d’abord « Que voulez-vous faire ? » et montre six choix courts d’un coup, sans réponse cochée d’avance : voir plusieurs chroniques l’une sous l’autre, sans chiffre qui les compare, ou comparer (avant et après un changement, plusieurs personnes, plusieurs lieux, plusieurs moments, deux observateurs). Elle demande ensuite les chroniques ou les groupes, avec un bouton d’ajout dans chaque groupe. ActoGraph ne range rien sans vous.

Pour voir ensemble, le menu du projet dit **Vue d’ensemble** et **Chroniques** à la place de **Comparaison** et **Groupes**, et aucun chiffre ne compare les chroniques. **Comparer des groupes** reste proposé, sans rien perdre.

- **Comparaison** est la page d’arrivée. Vous choisissez l’observable qui vous intéresse, puis ActoGraph écrit ce que vous avez noté dans chaque groupe (par exemple : « Assis » occupe 5 % du temps avant le changement, contre 56 % après), place un point par chronique et explique comment lire ces chiffres, sans verdict. Les graphes de chaque chronique sont à côté, chacune avec l’apparence de son propre graphe. **Changer de comparaison** rouvre les situations proposées sans perdre les rangements déjà faits.
- **Groupes** montre les groupes du projet. Au départ ils sont vides : vous y ajoutez des chroniques, ou vous demandez de l’aide pour ranger d’après le nom, l’heure, le jour ou la date d’un changement, en voyant un aperçu avant d’accepter. Seules les chroniques que vous cochez changent de groupe. Quand des chroniques couvrent la même période, ActoGraph demande de quoi il s’agit : la même séance notée par deux observateurs, des situations différentes, ou une copie ajoutée par erreur. À partir de trois chroniques, vous répondez pas à pas : une réponse, les chroniques concernées, puis les autres. ActoGraph dit ce que la réponse va changer avant que vous validiez, et vous pouvez l’annuler aussitôt. Quand la même séance a été notée par plusieurs observateurs, vous choisissez la chronique comptée dans les statistiques. Les autres restent visibles et servent à voir si les observateurs ont noté la même chose.
- **Observables** réunit les observables qui portent le même nom. Si les noms diffèrent, c’est vous qui décidez : ActoGraph pose une question, ne rapproche rien tout seul, et vous pouvez séparer des homonymes ou garder un observable à part. Les catégories aux noms proches, ou devenues identiques après un renommage, font l’objet d’une question avant les observables. **Réunir avec une autre catégorie…** en réunit plusieurs d’un coup sous le nom que vous choisissez, et dit pourquoi quand c’est impossible.
- **Statistiques** donne le même poids à chaque chronique. Un observable prévu mais jamais relevé vaut zéro. Si le protocole ne le prévoit pas, la chronique reste hors de cette moyenne. Une seule liste, **Comparer selon**, change la comparaison ou en prépare une autre. **Vue globale** donne le tableau général ; **Par catégorie** montre toutes les catégories ou une seule, avec la part du temps, la durée moyenne et la valeur de chaque chronique, dans l’ordre du protocole ou le plus grand écart d’abord. **Transitions** part d’un état initial et montre ce qui le suit, la fréquence d’un passage et le temps avant le retour. **Statistiques conditionnelles** montre une catégorie pendant que des conditions sont remplies (ET, OU, On, Off), comme dans une chronique. **Entre observateurs** mesure l’accord sur une même séance. Les tableaux s’exportent en CSV ou Excel.

Les chroniques vides ou sans fin sont signalées et écartées des moyennes. Les Parcours ne peuvent pas être ajoutés. Une chronique convertie en Parcours reste signalée dans la liste et sort des calculs. Si elle redevient une saisie manuelle, ses rapprochements reprennent effet, sauf si vous les avez remplacés entre-temps.

Depuis une chronique du projet, les flèches du bandeau passent à la précédente ou à la suivante. Elles conservent la page si elle figure dans le menu de la nouvelle chronique et si ses relevés le permettent. Par exemple, depuis les Statistiques du projet, passer à un Parcours ouvre son Atelier. Le bouton au nom du projet ramène à la page du projet d’où vous êtes parti.

Copier le projet conserve ses liens et ses réglages. Le supprimer conserve ses chroniques. Avant de supprimer une chronique, la confirmation cite les projets concernés. Les changements apportés à la chronique sont pris en compte à la prochaine ouverture du projet.

Au-dessus des graphes d’un projet, une seule rangée porte **Affichage**, **Exporter** et **Agrandir**, qui leur donne toute la fenêtre. **Affichage** réunit tous les réglages : la hauteur (jusqu’à 30 %, ou **Tout voir à l’écran**, dans la limite de ce minimum), l’ordre des chroniques, les couleurs et les catégories. La hauteur et l’ordre sont enregistrés dans le projet et suivis par l’image exportée ; le graphe de chaque chronique, dans sa propre page, ne change pas. Quand les chroniques n’ont pas les mêmes observables, changer l’ordre peut changer l’ordre, l’orthographe et la couleur commune des observables dans les statistiques. Quand un observable n’a pas la même couleur partout, ActoGraph le signale. La fenêtre **Couleurs communes** montre les observables concernés et le nombre de chroniques par couleur : vous choisissez une couleur pour chacun, ou pour tous d’un coup. Le graphe de chaque chronique, dans sa propre page, garde ses couleurs.

Le fichier [`.jproject`](features/projets.md#fichier-et-transactions) rassemble le projet et ses chroniques, sans les vidéos. L’import crée un nouveau projet et de nouvelles chroniques. Sur le web, il faut assez de places pour toutes, dans la limite de 300 chroniques actives par défaut. Un [assistant externe connecté par MCP](features/mcp.md#projets-de-comparaison) peut aussi lire, comparer, exporter et modifier les projets avec historique et annulation.

### Protocole

![Écran Protocole : catégories et observables d'une observation fictive](images/protocole.png)

- Créer des catégories continues ou ponctuelles et leurs observables, les décrire, les renommer.
- Les réordonner à la souris, copier une catégorie, déplacer un observable d'une catégorie à l'autre.
- Importer et exporter le protocole en CSV ou Excel, ou le reprendre d'un fichier V1.
- Ranger les catégories dans des groupes.
- Donner à une catégorie une fin explicite, pour qu'un état s'arrête sans qu'un autre commence.

Détails : [protocoles](protocol.md).

### Observation

![Écran Observation : les boutons du protocole et la liste des relevés](images/observation.png)

**Enregistrer**
- Démarrer, mettre en pause, reprendre, terminer.
- Un bouton par observable, que l'on dispose librement à l'écran.
- Avec une vidéo : lecture de 0,25× à 2×, relevés calés sur le temps de la vidéo et repérés sur sa barre de lecture.
- Suivre le graphe pendant la saisie grâce au mini-graphe.
- Détacher les boutons, la vidéo ou le mini-graphe dans une autre fenêtre.

**Corriger**
- Modifier l'heure, le libellé, le type ou la description d'un relevé directement dans la liste.
- Ajouter, copier, supprimer des relevés, écrire un commentaire.
- Chercher, et remplacer un libellé partout.
- Corriger automatiquement les incohérences (pause sans reprise, fin manquante).
- Voir signalés les relevés hors session ou sans observable correspondant.
- Importer et exporter les relevés en CSV ou Excel.
- En saisie manuelle, travailler par plages (début, fin, durée) plutôt que relevé par relevé.
- Se voir proposer de reculer le début quand on saisit une date antérieure.

Détails : [relevés](reading.md), [pauses](pauses.md).

### Graphe

![Écran Graphe : une observation fictive de 45 minutes, avec une frise et deux catégories en lignes](images/graphe.png)

**Lire**
- Zoomer, se déplacer, lire l'heure exacte sous le curseur.
- Choisir le format du temps.
- Choisir la période affichée avec une réglette à deux poignées, de plusieurs siècles à la milliseconde.
- Un axe du temps qui s'adapte à la durée visible, ou des graduations fixes : année, mois, semaine, jour.

**Mettre en forme**
- Afficher chaque catégorie en lignes, en frise ou en arrière-plan, ou la masquer. Un arrière-plan couvre tout le graphe, une grande catégorie (la sienne ou une autre) ou une seule catégorie, et reste visible autour des frises. Il prend exactement la couleur choisie ; un trait ou un point de couleur trop proche y est entouré d'un liseré.
- Régler couleurs, épaisseurs et motifs ; étirer les axes ; régler la taille des textes et l'inclinaison des dates.
- Dessiner des événements en traits verticaux sur tout le graphe.
- Le temps entre deux séances (Terminer, puis Démarrer) est grisé comme une pause, dans un gris très clair.
- Écrire le nom des états dans les frises et régler leur hauteur.
- Appliquer une palette de couleurs en une fois ; la fenêtre s'ouvre sur la palette en place.
- Retrouver le format du temps, les graduations, les axes, les frises et les annotations sous un seul bouton, « Affichage » : l'essentiel d'abord, le reste sous « Réglages fins ».

**Exporter**
- Exporter le graphe, la légende ou les deux, en PNG (fond transparent possible), JPEG ou SVG.
- Exporter seulement la période affichée, avec ou sans les annotations.

Détails : [graphiques](graph.md).

### Ajuster et annoter sur le graphe

![Graphe annoté : une zone et deux bulles sur une observation fictive, sous les boutons Consulter, Ajuster et Annoter](images/graphe-annote.png)

Trois outils, sur la page Graphe et dans l'Atelier : **Consulter** ne modifie rien, **Ajuster** corrige les relevés, **Annoter** ajoute des commentaires.

**Ajuster**
- Faire glisser un changement d'état, une plage entière ou un événement. Au doigt, il faut d'abord maintenir l'appui une seconde : un simple passage du doigt ne modifie rien.
- Cliquer sur un état ou sur une ligne vide pour remplacer, ajouter ou supprimer.
- Quand deux points sont trop proches pour être saisis sans erreur, « Agrandir ici » resserre la période affichée autour d'eux.
- Le graphe, les statistiques et les exports suivent, puisque ce sont les relevés qui changent.
- Pour une observation en direct, au chronomètre ou sur vidéo, un avertissement est à accepter une fois par chronique, et l'on peut choisir d'ajuster une copie.
- Les relevés d'origine de ces observations sont gardés : on peut les revoir, les superposer au graphe en pointillé et les rétablir.

**Annoter**
- Poser une bulle avec une flèche, réduite si l'on veut à une pastille dont le texte s'ouvre au survol, ou une zone colorée avec un titre.
- Étendre une zone ou une flèche sur une ou plusieurs catégories, ou sur quelques observables, en tirant ses bords.
- Le corps des flèches pleines couvre toute la hauteur des lignes choisies. Dans une zone colorée, le titre conserve les retours à la ligne et se répartit sur la largeur visible, à l'écran comme à l'export.
- Choisir la forme (cadre, bulle de parole, nuage, éclat, texte seul, zone, flèche d'épisode) et la couleur. Elles n'ont pas de sens imposé : chacun peut leur donner un nom, par exemple « Verbatims ».
- Masquer une annotation sans la supprimer, pour garder un graphe de travail complet et en sortir une image allégée.
- Ouvrir la liste des annotations à côté du graphe : les relire par heure, forme ou couleur, les corriger, écrire sa synthèse, tout copier dans un document.
- Afficher ou masquer les annotations, avec le bouton « Affichage ».
- Les retrouver dans le fichier `.jchronic`, dans les images exportées et dans une feuille « Annotations » de l'export Excel.

**Revenir en arrière** : annuler et rétablir chaque action, choisir dans la liste jusqu'où revenir, ou tout annuler. Cette liste s'efface à la fermeture de la chronique.

Détails : [ajuster et annoter](features/ajuster-annoter-graphe.md).

### Atelier

![Atelier : un parcours professionnel fictif de 2009 à 2024, en frises](images/parcours.png)

L'Atelier réunit saisie et graphe sur un seul écran. C'est l'écran d'ouverture d'un Parcours ; l'interface complète reste à un clic. Le menu d'un Parcours montre Atelier et Statistiques sur toutes ses pages ; Protocole, Observation et Graphe, ouverts depuis l'Atelier, ont en haut un retour vers lui.

- Ajouter des lignes et de grandes catégories, les renommer sur place, les réordonner ; glisser une ligne d'une grande catégorie à une autre.
- Cliquer dans une ligne pour ajouter une plage, sur une plage pour la modifier, ou faire glisser ses bords. Une année seule suffit : `2008`.
- En cas de chevauchement, voir ce qui sera raccourci ou coupé avant d'accepter.
- Poser des événements : des traits verticaux sur tout le graphe, montrés dès la saisie de la date.
- Régler hauteur, étiquettes et couleurs, puis exporter l'image.

Détails : [Parcours](features/parcours.md), [Atelier](features/atelier.md).

### Statistiques

![Écran Statistiques : répartition du temps entre les activités d'une observation fictive](images/statistiques.png)

- **Vue globale** : durée d'observation, nombre de relevés, pauses, durée par catégorie, et par groupe.
- **Par catégorie** : part du temps, durée et nombre d'occurrences de chaque observable, avec diagrammes.
- **Statistiques conditionnelles** : croiser les catégories sous conditions, par exemple « les postures pendant l'emballage ».
- Compter ou exclure les pauses, au choix pour chaque chronique, avec le même effet dans les trois vues. Dans les statistiques conditionnelles, un état en cours reste « on » pendant une pause exclue.
- Compter ou exclure le temps entre deux séances, de la même façon.
- Exporter les tableaux en Excel ou CSV, les diagrammes en PNG ou JPEG. L'export donne aussi les durées en secondes et les pourcentages en nombres, à utiliser dans une formule.

Détails : [statistiques](statistics.md).

### Enregistrer et partager

- Les données restent sur l'ordinateur. Aucune connexion n'est nécessaire pour travailler, une fois la licence professionnelle activée ou l'accès étudiant choisi.
- Une copie de sécurité est vérifiée toutes les 10 minutes.
- Exporter une chronique en `.jchronic` pour la transmettre ou la reprendre sur un autre poste.
- Envoyer ou récupérer jusqu'à dix chroniques par le cloud actograph.io, seulement quand on le demande.

### Préférences

Une ligne par réglage : français ou anglais, thème clair ou sombre, et les autres choix de l'application. Un clic sur le profil, en bas à gauche, les ouvre directement ; on y trouve aussi le changement de licence sur le bureau, et la page de confidentialité sur le web. Le bureau vérifie les mises à jour et propose de les installer.

Le thème sombre couvre toutes les pages et les fenêtres détachées. Le graphe et les diagrammes y restent sur fond blanc, identiques à l'image exportée. Le logo affiché dans l'application porte un petit détail à Noël, au Nouvel An, à Pâques et à Halloween.

### Assistants IA (MCP)

**ActoGraph ne contient pas d'IA.** L'assistant est un outil extérieur, celui de l'utilisateur (Claude, ChatGPT, Cursor, VS Code ou toute application compatible MCP) : il se connecte à ActoGraph et travaille sur ses chroniques, avec son accord. La fonction est ouverte aussi en accès étudiant et se règle dans Préférences, section repliée « Assistants IA ». Elle est éteinte par défaut sur le bureau. Sur le web, elle est allumée par défaut, mais aucune application n'a d'accès sans l'accord de l'utilisateur.

- **Le protocole se construit avec l'utilisateur, pas à sa place.** L'IA lui demande ce qu'il veut observer, pourquoi, et quelles sont ses hypothèses de départ. S'il ne sait pas, elle suggère des pistes comme le ferait un ergonome senior, et c'est lui qui choisit. Un protocole déjà prêt est créé tel quel ; à partir de notes, l'IA propose un classement et attend l'accord.
- **La démarche laisse une trace.** ActoGraph refuse une nouvelle catégorie si l'IA ne déclare pas comment elle a été décidée. Dans les préférences, « Derniers changements de votre assistant » montre cette déclaration : d'où vient le protocole, ce que l'utilisateur veut observer, ses hypothèses.
- Éteindre l'accès à tout moment : la coupure est immédiate. L'allumer demande de lire un avertissement, repris sur le web dans l'écran d'accord.
- Sur le bureau : créer une clé et coller un bloc de configuration dans l'application d'IA. ActoGraph doit rester ouvert.
- Sous Windows, le connecteur reste ouvert quand ActoGraph se met à jour. Pour un assistant déjà configuré, remplacer une fois la valeur de `command` indiquée dans Préférences > Assistants IA, puis quitter complètement l'assistant et le relancer. La clé reste valable. Tant que ce n'est pas fait, l'assistant l'explique lui-même dans la conversation.
- Sur le web : l'application d'IA demande l'accès, et un écran d'accord montre où l'accès repart et si l'application est reconnue. Les applications connectées se coupent une à une.
- L'IA peut lire les chroniques, calculer les statistiques, exporter, dessiner le graphe, créer une chronique complète avec des dizaines de relevés d'un coup, et corriger en masse.
- Votre assistant peut ranger les catégories dans des groupes (les grandes catégories dans l'Atelier d'un Parcours) : créer un groupe, y placer une catégorie ou l'en sortir, le renommer, le réordonner, le dissoudre. Il propose, vous décidez, et tout s'annule.
- À votre demande, votre assistant IA pose une zone ou une flèche sur plusieurs lignes du graphe, déplace le cadre d'une bulle ou la hauteur d'une flèche sans changer le moment visé, montre ou masque les annotations, et règle les frises, l'axe du temps et la plage visible.
- Un fichier trop gros pour la discussion est enregistré dans `Documents/Actograph/IA` sur le bureau. Sur le web, l'IA donne un lien de téléchargement direct, sans connexion, valable une heure pour toute personne qui l'a.
- Trois actions demandent l'accord de l'utilisateur : supprimer des chroniques, vider une chronique, annuler par-dessus un travail fait à la main.
- Dans les préférences, « Derniers changements de votre assistant » liste ses interventions, avec « Annuler » et « Restaurer la chronique ».
- Quand l'IA modifie la chronique ouverte, un avis demande de la recharger.
- En accès étudiant, l'IA dispose de tous les outils. Ses graphes portent la mention « Accès étudiant » et les statistiques qu'elle reçoit le signalent. Une licence professionnelle supprime ces mentions.

Détails : [assistants IA](features/mcp.md).

### Mises à jour, versions et aide

- Quand le bureau détecte une mise à jour, sa fenêtre s'ouvre directement, sans question préalable. Elle donne le numéro proposé et ce que la version apporte, avant tout téléchargement.
- Le détail (nouveautés, améliorations, corrections) se déplie avec « Voir le détail ».
- « Plus tard » ferme la fenêtre ; un rappel à l'accueil permet de la rouvrir.
- « Historique des versions », en bas du Centre d'aide de l'accueil et dans Aide, onglet « À propos », liste les versions jusqu'à celle que l'on utilise. Il se lit hors ligne.
- Le numéro de la version utilisée est affiché à l'accueil, sur le bureau comme sur le web.
- Chaque application ne liste que ses propres versions : l'application de bureau celles du bureau, ActoGraph Test celles de test, l'application web celles du web.
- Sur actograph.io, la page [Historique des versions](https://actograph.io/fr/release-notes) liste les versions de production du bureau et du web.

Détails : [historique des versions](features/historique-des-versions.md).

## Les applications

| Application | Pour qui, pour quoi | État au 28 décembre 2026 |
|---|---|---|
| **Bureau** (Windows, macOS, Linux) | Le logiciel complet, hors ligne | Version officielle **3.11.0** |
| **Mobile** (Android, iOS) | Relever sur le terrain, consulter relevés et graphe, échanger par le cloud. Sans statistiques, vidéo ni mise en forme du graphe. Parcours, saisies manuelles et vidéos : consultation seulement | Code en version 1.3.10 (Android 7 ou plus récent, iOS 14 ou plus récent). [Google Play](https://play.google.com/store/apps/details?id=com.actograph.mobile), [App Store](https://apps.apple.com/fr/app/id1320016064) |
| **Web** | Les écrans du bureau dans un navigateur, avec connexion permanente | Version **3.11.0** sur [v3.actograph.io](https://v3.actograph.io), [détails](web.md) |
| **ActoGraph Test** | Essayer la prochaine version à côté de l'officielle | Réservé aux testeurs ([recette](plans/20261217-recette-bureau.md)) |

Le site [actograph.io](https://actograph.io/fr/), l'espace client et le cloud sont développés dans un autre dépôt.

## Accès étudiant et licences

L'installeur est le même pour tous. Au premier lancement, on choisit « étudiant·e » ou « professionnel·le ».

- **Étudiant·e : gratuit**, sans clé, pour un usage académique non commercial. [Télécharger](https://actograph.io/fr/get).
- **Tout autre usage : une licence par utilisateur**, annuelle ou permanente. Cela comprend l'enseignement et la recherche, avec un tarif Éducation. [Voir les tarifs et demander un devis](https://actograph.io/fr/pricing).

| | Accès étudiant | Licence professionnelle |
|---|---|---|
| Écrans et exports | Tous | Tous |
| Mention à l'écran | Filigrane « Accès étudiant » sur le graphe, bandeau sur les statistiques | Aucune |
| Activation | Aucune, même hors ligne | Une clé, saisie une première fois en ligne |
| Assistants IA (MCP) | Tous les outils, mention sur les graphes et les statistiques | Tous les outils, sans mention |

Offres, cas des établissements d'enseignement, comptes et sièges : [comptes et licences](comptes-et-licences.md). Le texte qui fait foi est la [licence](../LICENSE).

## Ce qui est disponible, ce qui est en test

La version **3.12.0** du 1er janvier 2027 range projets et chroniques par date sur l'accueil et écrit l'unité de temps sous les graphes d'un projet. La **3.11.0** du 31 décembre 2026 refait les statistiques des projets (toutes les catégories avec part du temps et durée, transitions, statistiques conditionnelles à plusieurs conditions) et propose de réunir les catégories de même nom ou presque. La **3.10.0** de la veille guide pas à pas quand des chroniques d'un projet se ressemblent, propose des couleurs communes et ne coupe plus les mots dans le titre d'une zone étroite. Les versions **3.9.1** (web) et **3.9.2** (bureau) du 29 décembre corrigent les titres des zones et la hauteur des flèches. Sous Windows, la **3.9.2** permet de garder le connecteur de l’assistant IA ouvert pendant les mises à jour. La **3.9.0** du même jour simplifie les projets, le menu « Affichage » du graphe, les bulles et les préférences. La **3.8.0** du même jour permet, au bureau et sur le web, d'étendre une zone ou une flèche du graphe sur plusieurs catégories, et « Tout afficher » montre toute la chronique même quand l'axe du temps est étiré. La **3.7.0** du 28 décembre avait apporté les formes et les couleurs des annotations, leur masquage une par une et leur liste avec une synthèse. Ce que chaque version a apporté se lit dans l'[historique des versions](../changelog/).

Une fonctionnalité ajoutée ensuite sur `main` porte la marque 🧪 jusqu'à la version officielle suivante. À la publication de celle-ci, retirer les marques devenues inutiles et mettre à jour les numéros de version.

## Limites à connaître

- **La vidéo n'est pas dans le fichier exporté** : seul son emplacement l'est. Sur un autre poste, il faut la fournir à part.
- **Les graphes d’un projet** réduits à la hauteur minimale ne tiennent pas forcément tous à l’écran, par exemple six longues journées sur un petit écran.
- **Un projet dont la hauteur a été réglée**, et son fichier `.jproject`, ne s’ouvrent pas dans une version antérieure à la 3.6.0.
- **Une annotation masquée** réapparaît, avec l'aspect d'origine, si la chronique est ouverte dans une version antérieure à la 3.7.0.
- **La fusion** ne reprend pas les relevés d'origine, ni les réglages qui diffèrent entre les deux chroniques. Elle refuse de mélanger dates et chronomètre. Jusqu'à la version 3.1.3, elle perdait le début et la fin de la seconde séance : le graphe et les statistiques s'arrêtaient à la première. Une chronique fusionnée ainsi est à refaire depuis les originales.
- **Ajuster** ne déplace ni le début, ni la fin, ni les pauses, et ne s'applique pas aux catégories en arrière-plan. Deux événements placés au même instant se corrigent dans la liste des relevés.
- **L'Atelier** est à l'étroit sur un écran de téléphone.
- **Les dates** vont de l'an 1 à l'an 9999.
- **Les nouveautés d'une mise à jour** demandent un accès à Internet. Sans lui, la fenêtre indique que le détail n'est pas disponible et l'installation reste proposée.
- **Les assistants IA** n'ont pas été essayés sur Windows ni macOS, ni avec les applications d'IA hébergées. L'IA ne peut ni enregistrer en direct, ni toucher aux vidéos, ni fusionner des chroniques.
- **Le cloud** transporte des chroniques sur demande. Il ne synchronise pas les postes en continu.
- **Le mobile** n'affiche pas le type d'une chronique, ne montre aucune statistique et ne modifie pas le graphe. Il dessine le graphe avec les réglages et les annotations du bureau, et rend la chronique au bureau sans perte. La plage de temps choisie sur le bureau n'y est pas appliquée : le graphe entier est affiché.
