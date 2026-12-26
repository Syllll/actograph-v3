# Vérification des projets de comparaison 🧪

Les essais utilisent des données fictives. Les règles et les limites sont décrites dans [Projets de comparaison](projets.md). Les résultats ci-dessous concernent les essais locaux du 26 décembre 2026 avec Node 20. Les références courtes renvoient aux fichiers suivants.

- [Web](../../e2e/web/projets.spec.cjs) exerce les écrans sur la pile Docker. [Bureau](../../api/test/desktop/projects.cjs) passe par l’API SQLite empaquetée.
- [Core](../../packages/core/src/__tests__/projects.test.ts) vérifie les associations, les chiffres et les fichiers. [Tracé](../../front/src/pages/userspace/project/graph/layout.test.ts) vérifie les coordonnées et le repli.
- [HTTP](../../api/src/core/observations/services/web-observations.spec.ts) teste le service avec de vraies transactions. [MCP](../../api/src/mcp/tools/write/projects.spec.ts) appelle les outils et relit les données.
- Les mentions « inspection » concernent le code. Elles distinguent ces contrôles des clics effectués dans Chromium.

## Accès et données

| Règle | Vérification |
|---|---|
| Une chronique dans plusieurs projets, sans mutation | HTTP copie les mêmes membres et supprime un seul projet. MCP compare observations, protocoles, relevés et graphes avant et après création, édition, copie et export. |
| Accès étudiant | Web crée, compare, vérifie le filigrane du graphe, sa présence dans le SVG et la mention sur les statistiques. MCP vérifie `studentAccess`. |
| Bureau, web et navigation compacte | Bureau crée et réimporte après redémarrage. Web passe à 390 × 844, ouvre le graphe puis supprime une chronique depuis la liste. [Accueil](../../e2e/web/accueil.spec.cjs) vérifie le clavier. Le mobile natif reste inchangé. |
| Un fichier par projet, stockage dans le compte courant | Web télécharge un seul fichier à trois chroniques. HTTP lève une erreur pour un identifiant étranger et importe des données avec de nouveaux identifiants dans le compte destinataire. |
| Parcours | Core, cas `handles local midnight`, refuse l’ajout avec `PROJECT_PARCOURS` puis vérifie le statut après conversion. L’[explication](../../packages/core/src/projects/i18n/index.ts) précise la différence entre dates et durées. |
| Quota web | HTTP met deux requêtes en concurrence pour la 300e place. Une seule aboutit. L’essai du graphe importe 300 chroniques dans un compte vide. |
| Lecture et écriture MCP | MCP compare les moyennes au résultat de l’analyse HTTP passée dans core. Il vérifie une simulation sans écriture, les mêmes avertissements après création, le rejeu par `requestId`, l’annulation du lot et l’invalidation d’une confirmation périmée. |
| Textes et assistant externe | Contrôle local des 180 clés des dictionnaires [français](../../front/src/i18n/fr/projects.ts) et [anglais](../../front/src/i18n/en-US/projects.ts), avec les mêmes paramètres et sans tiret cadratin. Inspection des textes des projets et du [guide de connexion](mcp.md#projets-de-comparaison). |

## Protocoles et critères

| Règle | Vérification |
|---|---|
| Réunion par nom, nature et catégorie | Core, cas `keeps stable matches` et `matches normalized spaces`, réunit casse, espaces et formes Unicode, distingue Entrée et Entree et sépare continu et ponctuel. |
| Observables partiels, choix de compter ensemble ou à part | Web répond « Oui, c’est… » pour Déchiffrer et Lire puis vérifie la disparition de la question. Core vérifie les décisions `apart` et le rapprochement de A et B avec ABC, soit deux occurrences et 10 s. |
| Catégories de noms différents | Core réunit puis dissocie deux catégories et leurs homonymes, et conserve les deux séries quand une chronique apporte les deux catégories. Inspection de [Protocole](../../front/src/pages/userspace/project/Protocol.vue) et de son [menu](../../front/src/pages/userspace/project/CountMenu.vue) pour la distinction entre menu et question. |
| Séparation réversible, clés stables, absence de cycles | Core sépare puis réunit un homonyme renommé, refuse le lien inverse et les natures incompatibles, redemande une décision pour un nouvel élément et retire un élément disparu. HTTP vérifie la liaison après renommage dans le protocole enregistré. |
| Absence et zéro | Core, cas `never fills`, distingue les dénominateurs. MCP vérifie une seule mesure de valeur zéro pour le code prévu dans un seul protocole. |
| Profil propre à un groupe, aucun élément commun | Core obtient trois lignes propres et un seul écart de 50 points, puis aucun écart pour deux protocoles disjoints. Inspection de [la vue d’ensemble](../../front/src/pages/userspace/project/statistics/OverviewPanel.vue) pour les profils et le rappel sur les autres codages. |
| Critères et valeurs propres au projet | Web choisit Moment parmi les suggestions, crée Avant et Après et affecte les trois chroniques. Core renomme sans perdre les identifiants, retire une valeur puis un critère et vérifie le nettoyage des affectations. |
| Comparer ou réunir, À préciser | Core vérifie la chronique sans valeur hors des groupes et recompte les protocoles admissibles avec `compareProject(prepared, null)`. |

## Calculs

| Règle | Vérification |
|---|---|
| Une voix par chronique, pourcentage et taux horaire | Web vérifie (15/60 + 90/120) / 2 = 50 % et 12/60 = 20 %. Matin donne 15 000 ms, une occurrence, 25 % et 60 par heure. Le CSV de la page individuelle donne une occurrence, 15 s et 25 %. |
| Même moteur et mêmes réglages | Core, cas `uses exactly`, compare strictement les durées, nombres, pourcentages et taux de chaque observable aux statistiques individuelles. Huit combinaisons couvrent pauses et intervalles inclus ou exclus, avec ou sans dernière Fin, deux séances, des ex æquo, une fin d’état, du continu et du ponctuel. MCP modifie les deux réglages du projet. |
| Inachèvement, saisie manuelle et vide | Core vérifie le statut sans Fin, y compris avec `endRequired` et sur vidéo, le statut vide et le nombre de chroniques effectivement comptées. |
| Temps écoulé et heure réelle | Core vérifie une position civile à 172 801 000 ms et l’absence de position pour chronomètre et vidéo. Tracé vérifie le passage à minuit et le retrait des chronomètres. |
| Petits groupes | Web trouve trois points pour Lire. MCP vérifie `smallSample`. Inspection de [Statistiques](../../front/src/pages/userspace/project/Statistics.vue) pour le texte de prudence. Les écarts sont descriptifs. |
| Interruptions et limite des cinq minutes | Core, cas `computes interruptions`, compte trois interruptions sur 613 s. Les retours à 2 et 300 s donnent une médiane de 151 s. Celui à 301 s est perdu. Séquence la plus longue de 4 s. |
| Juste après et mode conditionnel | Même essai, B suit A trois fois sur quatre. A occupe 3 des 5 secondes de X, soit 60 %. MCP appelle les deux calculs sur une autre catégorie. |
| Accord et tolérance | Core compare dix secondes, dont neuf identiques, pour un kappa de 0,8. À une seconde de tolérance, accord et kappa valent 1. Avec un seul code, le kappa est indéfini (`null`) et représenté par un [tiret court](../../front/src/composables/use-projects/format.ts). |
| Second codage réservé à l’accord | Core compte une seule chronique sur deux et libère le second codage au retrait de la référence. HTTP vérifie suppression, restauration et refus d’un cycle. |

## Cycle de vie et fichiers

| Règle | Vérification |
|---|---|
| Suppression de chronique et restauration | Web vérifie le nom du projet dans la confirmation et la disparition de la ligne. MCP vérifie le message avant suppression, puis la place et la valeur retrouvées par annulation. |
| Suppression du projet | HTTP retrouve les deux chroniques. MCP exige une confirmation et restaure le projet avec ses liens en corbeille. Inspection du [message de conservation](../../front/src/i18n/fr/projects.ts). |
| Renommage, copie et fusion | HTTP, cas `follows renamed items`, réalise copie et fusion sans les inscrire au projet et retrouve la séance dans la prévisualisation. La reconnaissance par relevés est indicative. |
| Relevés ou protocole modifiés | Même essai, une nouvelle analyse retrouve le lien et la part recalculée de 65 %. |
| Copie du projet | HTTP compare les membres. MCP copie après réglage des pauses, rapprochement, séparation et second codage, puis relit la référence et exporte deux chroniques. |
| Annulations indépendantes | MCP restaure successivement le projet et la chronique, distingue leurs identifiants de requête et protège les modifications manuelles plus récentes. |
| Couleurs enregistrées et héritage | Core vérifie la première couleur disponible, les formes courtes et nommées, quatre couleurs distinctes par défaut et la conservation de la couleur du projet après échange. |
| Aucune annotation sur le graphe commun | Inspection de la [projection des périodes](../../packages/core/src/projects/periods.ts). Seuls les éléments utiles au calcul et au tracé sont transmis. Les graphes individuels sont inchangés dans le test MCP. |
| Repli au-delà de vingt et défilement | Tracé vérifie 300 lignes repliées et le découpage après zoom. Voir les [mesures locales](#mesures-locales). |
| SVG et PNG | Web vérifie les trois lignes, le texte du SVG et la signature binaire PNG dans les téléchargements. |
| CSV et Excel | Web contrôle les chiffres du CSV et la signature du classeur. Relecture locale avec ExcelJS des feuilles « Ce qui se compare », « Ce qui est propre à chacun » et « Chroniques ». Avant donne des cellules numériques 2, 2, 50, 45 et 30. Core vérifie que le nom `=X1` est protégé par une apostrophe. |
| JSON versionné et références portables | Core vérifie les positions, noms, clés, second codage et absence de référence aux identifiants de base. Bureau vérifie le format et la version 1. Les objets internes utilisent le [format individuel](../chronic.md). |
| Fichier invalide ou trop grand | Core rejette version, dates, références et champs inattendus. Le [service front](../../front/src/pages/userspace/project/catalogue.test.ts) refuse le dépassement avant lecture et le [pont web](../../front/src/platform/__tests__/web-bridge.test.ts) rejette une vidéo renommée. |
| Import indivisible, quota et fidélité | HTTP refuse deux chroniques pour une place, force une panne sur la seconde insertion et vérifie le retour à l’état initial. Avec deux places, les identifiants changent et toutes les mesures restent égales. Web retrouve 50 % et 20 % après import. Bureau retrouve les mêmes valeurs pour Avant et Après en important le téléchargement de Chromium avec `ACTOGRAPH_WEB_TEST_PROJECT`. |

## Persistance et concurrence

| Règle | Vérification |
|---|---|
| SQLite depuis 3.1.3 | Bureau prépare les 13 migrations historiques, un utilisateur, une chronique, un protocole et trois relevés, puis crée et exporte un projet. Après redémarrage, la période de 1 000 à 11 000 ms est identique dans le projet et son réimport. |
| Réouverture et retour arrière | Le [test SQLite](../../api/src/core/projects/projects-migration.spec.ts) rouvre avec l’ancien registre, annule la migration et vérifie les clés étrangères. Essai local complémentaire avec les sources API et core de `prod-v3.1.3` et les dépendances disponibles. L’ancienne API lancée par ts-node réexporte Lire à 09:00:01.123 UTC. Les trois relevés et les deux projets sont toujours en base. |
| PostgreSQL et transfert | Le [test PostgreSQL](../../api/test/web/postgres.cjs) contrôle le registre, reprend le dernier schéma SQLite web antérieur aux projets, migre, annule puis réapplique. Les 205 relevés restent présents. Le transfert historique ne prend pas une base du bureau. |
| Compte, rétention, droits et historique | [Sessions](../../api/src/core/security/web-session.spec.ts) teste effacement, échec et purge des comptes inactifs. Le [schéma MCP](../../api/src/mcp/db/mcp-schema.spec.ts) teste le journal et son retour arrière. MCP vérifie l’expiration à 30 jours. La pile web crée et relit le projet avec le rôle applicatif. |
| Sauvegarde et restauration | [Backup](../../e2e/web/backup.sh) restaure sur un volume neuf et relit la jointure entre un projet et sa chronique. Il exerce aussi les refus de restauration. |
| Propriétaire de chaque référence | Web utilise deux contextes authentifiés. HTTP vérifie des 404 sur le projet, les lectures et les membres étrangers. Les [cas d’isolation MCP](../../api/src/mcp/test/project-isolation.ts) couvrent les identifiants de projet, de chronique et d’intervention. |
| Écritures concurrentes | HTTP envoie deux éditions de même révision et obtient 200 et 409. MCP rejette une révision périmée et refuse d’annuler par-dessus une édition manuelle. |

## Mesures locales

Après compilation de core, `node scripts/benchmark-projects.cjs` traite 300 chroniques et 204 000 relevés de données. Préparation en 249 ms, recherche des doublons en 117 ms, lignes en 59 ms, cent changements de groupe en 177 ms, rapprochement et analyse en 101 ms.

Avec la [pile web locale](../web.md#tests-reproductibles) et Chromium installés, `node e2e/web/benchmark-projects.cjs` utilise le compte de test 963 puis le supprime. À 1 440 × 900, pour 300 chroniques de 200 relevés de données, les deux groupes repliés ne tracent aucun segment. Le délai des deux clics jusqu’à la deuxième image est de 66,6 ms. Sur 120 images de défilement, le 95e centile des intervalles vaut 16,8 ms. Le dernier écran contient 38 chemins SVG. Ces mesures excluent l’import et le réseau. Elles caractérisent une exécution locale et restent hors CI.
