# Parcours dans l'application bureau

Ce guide décrit le code de `main`. Ce qui n’est pas encore dans la version officielle 3.1.3 est signalé dans la [page produit](product.md#ce-qui-est-disponible-ce-qui-est-en-test). Pour installer l'application, utiliser la [page de téléchargement](https://actograph.io/fr/download). Pour développer, consulter le [guide de développement](developpement.md).

## Accès et accueil

Au lancement, Electron attend l'API locale et connecte automatiquement le compte de la machine. Le premier accès propose le mode étudiant gratuit ou l'activation pro avec une clé. Le compte cloud actograph.io est une connexion séparée, accessible depuis le tiroir ; il n'est pas nécessaire pour créer et analyser des chroniques locales.

**Mes chroniques** regroupe les chroniques locales, les actions de création/import et la chronique ouverte. Le tiroir peut se réduire en rail d'icônes avec infobulles. La navigation de la chronique ouverte propose **Protocole**, **Observation**, **Graphe** et **Statistiques**. Graphe et Statistiques sont désactivés tant qu'aucun relevé n'est présent.

Le menu trois points de chaque ligne, dans la liste récente comme dans la liste complète, permet de supprimer une chronique après confirmation de son nom. Les fichiers exportés et les copies cloud sont conservés. Une session en cours ou en pause doit être terminée avant la suppression. Pour la chronique ouverte, les écritures en cours sont attendues avant sa fermeture.

## Mettre à jour et lire les nouveautés

Quand une mise à jour est détectée, la fenêtre de mise à jour s'ouvre avec ce que la version apporte, puis **Télécharger la mise à jour** ou **Plus tard**. Après « Plus tard », un rappel à l'accueil la rouvre. L'**Historique des versions** est en bas du Centre d'aide de l'accueil et dans Aide, onglet « À propos ». Voir [historique des versions](features/historique-des-versions.md).

## Créer ou ouvrir une chronique

La création propose un menu **Type de chronique** à cinq entrées (voir [types de chronique](features/types-de-chronique.md)) :

- **Observation en direct** : événements horodatés en date et heure réelles.
- **Observation au chronomètre** : événements exprimés en durées relatives.
- **Observation sur une vidéo** : chronomètre lié au temps d'une vidéo locale sélectionnée.
- **Saisie manuelle** : saisie depuis des notes d'observation, avec dates/heures
  réelles ou durées relatives. Choisir un protocole nouveau ou à copier. Un
  protocole nouveau mène à son éditeur ; après copie, la page Observation
  s'ouvre directement. Aucun enregistrement ne démarre.
- **[Parcours](features/parcours.md)** : frise sur plusieurs années ; seul le nom
  est demandé et la chronique s'ouvre dans l'[Atelier](features/atelier.md).

Saisir le nom et, si utile, une description. Le protocole peut être vide ou copié depuis une chronique existante ; les sélecteurs de copie affichent les sources contenant au moins une catégorie. Une chronique ouverte mène à la page Observation. Sans protocole utilisable, cette page propose de créer ou importer un protocole avant d'enregistrer.

La puce du type de la chronique ouverte permet d'en changer. Le passage entre dates et durées est refusé dès qu'il existe des relevés (hors Début posé automatiquement en saisie manuelle) ou une vidéo, et une vidéo ne s'ajoute qu'avant le démarrage et ne se retire pas ; les autres conditions sont dans [Conversions](features/types-de-chronique.md#conversions). La vidéo reste un mode chronomètre avec `videoPath`, pas une troisième valeur d'`ObservationModeEnum`.

## Préparer le protocole

Créer des catégories puis des observables ponctuels ou continus. L'éditeur propose les champs d'ajout sur place, les modales d'édition et le glisser-déposer pour l'ordre. Le champ d'ajout d'observable s'ouvre à la demande depuis sa catégorie. Les touches saisies dans ces champs ne déclenchent pas les raccourcis d'observation.

Les noms d'observables doivent être uniques dans le protocole : les relevés les référencent par leur nom. Renommer ou modifier la description d'un observable peut mettre à jour les relevés associés lorsque la correspondance est non ambiguë. Voir [protocoles](protocol.md).

## Enregistrer une observation

En dehors du mode manuel, la barre de session regroupe **Démarrer / Pause /
Reprendre** et l'horloge ; le type est dans le bandeau de la chronique.
**Terminer** apparaît seulement pendant une session réellement démarrée, y
compris pendant sa pause :

1. **Démarrer** commence une nouvelle session ; **Reprendre** reprend une pause de la session courante.
2. **Pause** suspend l'enregistrement sans clôturer la session.
3. **Terminer** demande confirmation, crée le relevé STOP, remet le timer à l'arrêt et lance la correction automatique des relevés.

À l'ouverture, le statut est **Aucune observation en cours**, même si la chronique
contient d'anciens START, STOP ou PAUSE. L'horloge est neutre et Terminer est
absent. Après démarrage, le statut devient **Observation en cours**, puis
**Observation en pause** après Pause. Sans protocole utilisable, Démarrer est
désactivé. En calendrier, les boutons d'observables sont verrouillés pendant
une pause réelle ; en chronomètre, ils restent utilisables au temps figé après
démarrage. Avec une vidéo, les horodatages suivent `t0 + video.currentTime` et
aucun relevé de pause n'est créé automatiquement. La fin de la vidéo met en
pause ; elle n'applique pas le parcours Terminer. Voir [pauses](pauses.md).

En saisie manuelle, la barre affiche une notice dédiée. Les boutons de protocole
créent des relevés au temps de la sélection ou du dernier relevé. Les marqueurs
de début et de fin sont saisis via le type des lignes pour borner une journée
observée.

La table permet de chercher par nom, description ou ID, d'éditer sur place, de supprimer et de remplacer les occurrences d'une recherche. Le bouton **+**, dans l'en-tête Libellé, copie la sélection ou le dernier relevé ; dans une table vide, il crée le premier relevé. Le bouton **+** de chaque ligne, toujours visible avant le crayon, copie précisément ce relevé. Les brouillons sont validés avant l'ajout ; le focus passe ensuite à l'horodatage de la nouvelle ligne, après son affichage dans la table virtualisée. Une recherche active est conservée, avec une action pour révéler l'ajout si nécessaire.

Le choix d'un observable utilise un sélecteur commun à la cellule et au formulaire, organisé en colonnes par catégorie. Un repère coloré aide à relire les libellés. Un espace après le dernier relevé permet de le remonter sous l'en-tête sans ajouter de donnée. L'effacement complet demande confirmation. La table trie les relevés par temps et le panneau peut être redimensionné. Un bandeau signale les relevés ignorés dans l'analyse entre deux sessions ou après la dernière fin. Voir [relevés](reading.md).

Le **Mini-graphe**, dans la barre Observation, affiche un aperçu en direct de la chronique et repère le temps du relevé sélectionné. Il peut être déplacé, redimensionné ou détaché dans une fenêtre. Voir [mini-graphe](graph.md#mini-graphe-dans-observation).

## Analyser

Le **Graphe** utilise PixiJS pour les événements ponctuels et les segments continus. Il propose zoom, déplacement, réglages de temps et personnalisation des catégories/observables (couleur, épaisseur, motif, mode normal, fond ou frise). Le menu **Affichage** règle la taille du texte des deux axes et l'orientation des dates. **Exporter** propose le graphe, la légende ou les deux en PNG, JPEG ou SVG. Le PNG peut avoir un fond transparent. Les outils **Ajuster** et **Annoter** corrigent les relevés et posent des commentaires depuis le graphe : [ajuster et annoter](features/ajuster-annoter-graphe.md). Voir aussi [graphiques](graph.md).

Les **[Statistiques](statistics.md)** proposent une vue globale, une vue par catégorie et un mode avancé sous conditions. L'export des données est en Excel ou CSV selon la vue ; les vues nécessitant plusieurs feuilles imposent Excel. Les graphiques statistiques peuvent être exportés en PNG/JPG. Le calcul partagé vit dans `packages/core/src/statistics/` et l'interface dans `front/src/composables/use-statistics/`.

La page Observation permet de détacher des panneaux dans des fenêtres secondaires. `use-popout` et `use-window-sync` assurent leur coordination avec la fenêtre principale.

## Enregistrer, récupérer et échanger

Les données courantes sont persistées dans SQLite. L'export **`.jchronic`** produit un fichier portable ; **Enregistrer sous** crée une copie sous un nouveau nom. L'import accepte `.jchronic` et le format binaire `.chronic` de la V1. Le fichier exporté conserve le chemin vidéo mais ne transporte pas la vidéo elle-même.

Quand une chronique est ouverte, **Fusionner** dans le tiroir permet de choisir deux chroniques sources et de créer une troisième chronique. Les données sources sont conservées. Voir [fusion](chronic.md#fusionner-deux-chroniques).

Dans une chronique ouverte, les boutons **Importer** et **Exporter** du panneau **Relevés** et de la page **Protocole** manipulent des tableaux CSV ou Excel (`.xlsx`). L'import affiche un aperçu. **Ajouter** est sélectionné au départ. **Remplacer** demande confirmation et crée une sauvegarde dans Mes chroniques. Voir [échanges tabulaires](chronic.md#échanger-des-relevés-ou-un-protocole).

Les exports de chroniques et de graphes retiennent chacun le dernier dossier choisi sur cette machine, y compris après redémarrage. Annuler un dialogue ne change pas ce choix. Si le dossier n'est plus disponible, le dialogue revient au dossier Actograph habituel.

L'autosave vérifie les changements toutes les 10 minutes, conserve au maximum 20 fichiers et nettoie au démarrage ceux de plus de 7 jours. L'accueil permet de retrouver les fichiers de récupération. Voir [chroniques et fichiers](chronic.md).

Le cloud permet d'envoyer et de récupérer des chroniques après connexion avec l'email ou l'identifiant historique. Les actions de transfert sont explicites dans l'interface. Le nuage connecté ouvre une confirmation de déconnexion ; le changement de compte se fait dans la modale cloud. Voir [authentification cloud](authentification.md#cloud-actographio).

## Repères pour maintenir ce guide

Les sources principales sont `use-chronicle-actions`, `use-chronicle-navigation`, `CreateObservationDialog`, `ObservationSessionBar`, `ConvertChronicleDialog`, les composants `readings-side`, le tiroir et les composables d'autosave/cloud dans `front/src/`. Les captures des revues de septembre sont des preuves historiques, pas une référence visuelle de toutes les évolutions suivantes.
