# ActoGraph Étudiant en ligne, revue du plan du 17 décembre 2026

Cette revue complète le plan de Sylvain Meylan révisé avec Claude (Fable), `20261217-version-web-etudiante-Sylvain-Meylan.md`, base `591a573`. Elle conserve ses numéros de décision et de lot. Le document source est conservé localement. Le [guide web](../web.md) distingue les fonctions disponibles de la cible. [ActoGraph Test](20261217-recette-bureau.md) fait l’objet d’un plan bureau indépendant.

## Décisions du 17 décembre

| Décision | Choix | Incidence |
|---|---|---|
| D1 | Compte actograph.io existant | Le site authentifie. L’application ouvre sa propre session. Toute session web donne l’accès étudiant, y compris pour un client payant. |
| D2 révisée | PostgreSQL 18 pour le web, SQLite pour le bureau | Plusieurs classes peuvent écrire simultanément. Conserver une instance NestJS tant que les limites de débit sont en mémoire. Voir [évolutions et maintenance](../web-postgresql.md). |
| D3 | Lecture de la vidéo exclusivement locale | Aucun envoi de contenu vidéo. Le navigateur doit redemander le fichier après perte d’accès. |
| D4 | Application sur `https://v3.actograph.io` | Recommandation retenue pour le routage, `/api` sur la même origine, derrière Apache. L’API du site d’identification reste distincte. |

La V3 conserve **un seul frontend métier**. L’expérience de saisie ponctuelle séparée est écartée. Son scénario de vérification reste utile au lot 2, exporter une chronique depuis le navigateur, la rouvrir dans l’API du bureau sur une base vierge, puis comparer protocole, types, dates et relevés. Un second routeur ou un second format créerait une divergence inutile.

Le site, le cloud de transfert du bureau, les licences pro en ligne, la gestion des classes et le mobile sont hors de ce chantier. Le nom de domaine choisi ne vaut pas autorisation de changer les DNS, le site ou le serveur. Aucune publication au moyen des tags bureau ou mobile.

## Avancement de l’implémentation locale

Le [guide de démarrage](../web.md) permet de reproduire le parcours. Toute l’intégration se trouve sur la branche locale `feat/version-web-etudiante`. Les changements qui touchent les mêmes contrats sont regroupés par composant, avec des commits distincts pour le démarrage, l’API, le frontal, les outils de livraison et la documentation. Aucune branche distante, PR ou publication n’est nécessaire pour ces essais. Le document de conception initial reste inchangé.

| Lot | Implémentation | Preuve et limite |
|---|---|---|
| 0 et 1 | Décisions D1 à D4, SPA hash, pont web et routes protégées | Construction locale de la SPA et d’Electron. Le site d’identification est simulé. |
| 2 | Sélecteur de fichiers, lecture texte et binaire, téléchargements et annulation | [Tests fichiers](../../e2e/web/fichiers.spec.cjs) sur chronique v1, aller-retour JSON, aperçu CSV/XLSX, graphe et rapport d’erreur. |
| 3 | Échange de jeton, autorisations, quotas, limites de débit et transactions PostgreSQL | [Isolation et concurrence](../../api/src/core/observations/services/web-observations.spec.ts). Contrôle des copies et des modifications simultanées. |
| 4 | Accès étudiant, restauration, révocation, déconnexion entre onglets et réessai après panne | [Sessions](../../e2e/web/session.spec.cjs) et [parcours de travail](../../e2e/web/parcours.spec.cjs). Une connexion remplace la précédente. |
| 5 | Lecture locale par URL blob, transfert du fichier entre panneaux et resélection | MP4 synthétique de douze secondes étendu à 1,1 Go par une zone libre placée avant les échantillons vidéo. L’essai couvre la sélection, la lecture, la pause, le déplacement, le détachement et la reprise après rechargement. Une longue vidéo de cours reste à qualifier. |
| 6 | Web Locks, second onglet en lecture seule, synchronisation des panneaux et attente des écritures avant fermeture contrôlée | [Parcours multi-onglets](../../e2e/web/onglets.spec.cjs) et [tests de temps simulé](../../front/src/utils/observation-tabs.test.ts). Confirmer sur une vraie séance les seuils de durée et d’horodatage ci-dessous. |
| 7 | Calques de traduction français et anglais, libellés de compte, menus et mentions | [Contrôle des clés](../../front/src/platform/web-translations.test.ts). Compléter la revue visuelle sur les écrans de salle. |
| 8 | Images, Compose, routage par tag, configuration dédiée, copie chiffrée et restauration sur un volume neuf | [Exploitation](../deployment.md#version-web-étudiante). Le test local vérifie le refus d’écraser une base. Aucun serveur distant ou planificateur n’a été activé. |
| 9 | Export par chronique, suppression du profil web et purge configurable | [Tests de suppression et de rétention](../../api/src/core/security/web-session.spec.ts). La purge des profils est désactivée en local. |
| 10 | Parcours navigateur sur trois moteurs et [essai de charge](../../e2e/web/load.mjs) | 50 comptes fictifs en dix minutes, 6 099 écritures, 95e centile à 16,2 ms, aucune erreur et 50 suppressions réussies. Mesure historique sur la première version web SQLite. La capacité PostgreSQL reste à qualifier. |

### Écarts retenus

- Le développement utilise un seul ensemble d’écrans métier. Le compte du site et la session de travail ont deux jetons distincts. Aucune route d’authentification locale du bureau ne permet de contourner le site en web.
- Le serveur métier accepte une seule session par compte pour limiter les modifications depuis plusieurs postes. Les onglets d’une même session peuvent travailler sur plusieurs chroniques. Le titulaire d’une licence payante garde l’accès étudiant dans le navigateur.
- En développement, `api/.env.web` remplace le recours au fichier du bureau. L’API compilée démarre par `dist/src/main.js`. Le registre `migrations/postgres` est indépendant de la liste des migrations du bureau. `migrations/web` reste disponible pour la version web historique SQLite.
- Les modifications du processus Electron concernent le besoin distinct [ActoGraph Test](20261217-recette-bureau.md). Le bureau standard conserve sa passerelle, son preload et ses chemins. Aucun changement de code mobile ou du site.
- Chaque [tag web](../deployment.md#choisir-une-cible-et-un-canal) inclut la destination, `test` ou `prod`. Le nom sans canal proposé initialement est refusé pour exclure une destination implicite.

## Passage de la version web à PostgreSQL 18.7 le 17 décembre 2026

[ActoGraph web](../web.md) fonctionne sur le poste avec le service de comptes simulé. La procédure de [migration majeure](../web-postgres-ops.md#passer-de-postgresql-16-à-18) a été répétée sur un volume isolé puis appliquée à la base locale 16.13. La sauvegarde logique chiffrée a été restaurée sur un nouveau volume. Les contenus des neuf tables hors sessions et les valeurs des huit séquences ont été comparés avant et après le démarrage de l’API. Les 16 profils, 7 chroniques et 39 relevés sont conservés. Il n’y avait aucune session active. Le volume 16 est conservé.

Sur PostgreSQL 18.7, les 29 tests d’intégration passent, ainsi que les contrôles du schéma, de la reprise SQLite, des sauvegardes et du redémarrage. Quinze parcours ciblés sur Chromium, Firefox et WebKit ont vérifié la connexion, la séparation des comptes, la saisie et les échanges de fichiers. Le bureau sur SQLite a réimporté et réexporté les trois chroniques sans écart de protocole ou de relevés. Ces vérifications ciblées ne mesurent pas la capacité en salle.

## Recette locale de la version PostgreSQL 16 du 17 décembre 2026

La reprise de la base web SQLite a conservé 16 profils, 7 chroniques et 39 relevés. Les 12 sessions précédentes ont été invalidées. Le volume SQLite d’origine reste disponible pour un retour arrière. Le site de comptes est simulé.

| Contrôle | Résultat et portée |
|---|---|
| Application | 200 tests API et 567 tests du frontal réussis. Vérification des types et du lint. |
| Données web | 29 tests sur PostgreSQL, dont la concurrence et les droits entre comptes. Contrôle du schéma, du rejeu des migrations et de la reprise transactionnelle depuis SQLite. Sauvegarde chiffrée et restauration sur un volume neuf sans réactiver les sessions. |
| Parcours | 38 des 39 essais de la suite initiale réussis sur Chromium, Firefox et WebKit sous Linux. Sur WebKit, un MP4 synthétique de 1,1 Go a parfois échoué à la réouverture dans la fenêtre principale. Deux reprises isolées ont réussi. |
| Vidéo après correction | Le lecteur web réessaie une fois en cas d’erreur avant les métadonnées. Les neuf essais ciblés réussissent sur les trois moteurs, dont le réattachement de la vidéo de 1,1 Go, la rotation mobile et les échecs simulés. Les autres parcours n’ont pas été rejoués après ce changement. |
| Compatibilité | Les exports des trois navigateurs se rouvrent sur une base SQLite vierge avec le bundle du bureau. Les chroniques réexportées conservent le protocole et les relevés. |

Avant ouverture, vérifier Safari et les appareils utilisés en salle, le site de connexion réel et la [capacité avec plusieurs classes](../web-postgresql.md#exploitation-et-capacité). Aucune mesure de charge de la version précédente ne permet de déduire la capacité de cette version.

## Résultats historiques de la première version web SQLite du 17 décembre 2026

La version de bureau Test Linux x64 a été construite depuis la révision `07d5b7e` en version 3.1.3. Son manifeste indique le nom de tag prévu et le SHA-256 du paquet. Aucun tag n’a été créé. Les trois derniers exports du navigateur ont été comparés sur le bundle de l’API de cette révision. La première version web utilisait les dépendances du dossier de travail, où `front/yarn.lock` comportait déjà une modification locale. Ce fichier est resté intact. Une seconde construction des deux images web depuis l’archive de livraison Git, avec le verrou de dépendances versionné et des adresses fictives, a réussi sans lancement des services.

| Contrôle | Résultat et portée |
|---|---|
| Code partagé et applications | 233 tests du cœur, 371 du graphe, 187 de l’API et 567 du frontal. ESLint API et frontal, vérification des types et compilations locales. |
| Navigateur | 30 essais réussis en une seule exécution de Playwright, soit dix parcours sur chacun des moteurs Chromium, Firefox et WebKit sous Linux. Les essais incluent la vidéo de 1,1 Go et la resélection après rechargement. WebKit sous Linux ne remplace pas un essai Safari sur Mac. |
| Bureau | Deux AppImages Linux produites dans une copie de travail temporaire. Vérification du démarrage, des migrations, de l’arrêt et de la reprise du service local, en source et en bundle. Sur Test, deux démarrages sous Xvfb sans accès réseau externe, profil isolé, création, relevé, graphe et statistiques retrouvés. |
| Compatibilité | Un export de chaque moteur navigateur réimporté puis réexporté sur une base bureau vierge. Le nom, le mode, le protocole et les relevés correspondent. |
| Déploiement | 23 tests de scripts incluant les tags, l’injection du validateur et la soumission iOS simulée. Vérification de la configuration Compose des canaux et de leurs refus, du contenu de l’archive de transfert et de la rotation des sauvegardes. |
| Récupération | Sauvegarde SQLite à chaud avec compression et chiffrement, restauration dans un volume vierge, contrôles d’intégrité et de clés étrangères. Une seconde restauration au même endroit est refusée. Le volume de travail est conservé. |

Les essais n’ont fait intervenir ni service de comptes réel, ni clé client, ni serveur de publication. À ce stade, le critère de mise en service publique du plan initial reste ouvert. Pour la suite, qualifier d’abord le poste en salle puis le canal web de test et les paquets privés du bureau sur chaque plateforme. Le passage en production demande une décision distincte.

## Critères de passage du plan initial

| Lot | Objectif et condition de passage |
|---|---|
| 0. Décisions | D1 à D4 fixées pour développer en local. Traiter les prérequis d’ouverture ci-dessous avant mise en service. |
| 1. Démarrage | Construire la SPA en hash, installer le pont minimal et protéger les entrées. Sans session, afficher la connexion sans aucun appel natif. Construire Electron et vérifier l’absence du pont web dans le paquet. |
| 2. Fichiers | Étendre le contrat typé de `window.api` sans dupliquer les services. Tester ouverture et annulation, lecture texte et binaire, téléchargement, import v1, aller-retour `.jchronic`, CSV, XLSX, graphe et rapport d’erreur. Vérifier les mêmes opérations dans les dialogues natifs. |
| 3. API | Échanger un jeton vérifié auprès d’un site simulé, cloisonner deux utilisateurs, appliquer des limites et quotas atomiques. Vérifier contrat, concurrence et refus d’accès avant de brancher l’interface. |
| 4. Session et accès | Utiliser le site pour la connexion et les liens de compte. Restaurer l’accès étudiant sur chaque onglet et après rechargement. Tester les mentions sur le graphe et les statistiques, les menus sans fonctions cloud, puis la déconnexion partout sur un poste partagé. |
| 5. Vidéo | Lire un fichier local de plus de 1 Go par URL blob, sans chargement intégral en mémoire. Contrôler le réseau, le remplacement et la resélection après rechargement, y compris pour une chronique venant du bureau. |
| 6. Onglets | Synchroniser vidéo, boutons et mini-graphe. Vérifier que deux onglets ne peuvent pas éditer concurremment et que masquer un onglet ne réintègre pas un panneau. Mesurer les horodatages. |
| 7. Textes | Vérifier les deux langues, les termes du bureau à adapter, l’indication d’accès étudiant et les petits écrans. |
| 8. Exploitation | Préparer en parallèle après 1 et 3. Construire les images depuis la racine, isoler les ressources, tester une sauvegarde à chaud chiffrée hors hôte et sa restauration dans un volume vierge. Prévoir un retour du code et des données ensemble. |
| 9. Données | Après 3 et 4, démontrer export, suppression transactionnelle et purge sur horloge simulée. Contrôler les lignes dépendantes et les journaux. La suppression des données applicatives doit laisser le compte du site intact. |
| 10. Recette | Étendre les tests navigateur dès le lot 1. En fin de parcours, rejouer les cas complets sur Chromium, Firefox et WebKit, puis Chrome, Firefox et Safari en conditions de cours. Comparer au bureau sur le même SHA. |

## Points à préserver lors des évolutions

### Démarrage et fichiers, lots 1 et 2

- Le [démarrage partagé](../../front/lib-improba/composables/use-improba-init.ts) reconstruisait la route depuis le chemin HTTP avant l’installation du garde. La SPA doit laisser le routeur lire le hash pour conserver l’écran cible au rechargement. Protéger également les deux [routes de panneaux](../../front/src/router/routes.ts).
- Quasar peut charger plusieurs modules de boot en parallèle avant d’exécuter leurs fonctions. Installer le pont avant le démarrage des services, puis lire ses capacités à l’usage. Ne pas dépendre de l’ordre d’évaluation des imports.
- L’[échange tabulaire](../../front/src/services/observations/tabular-exchange.service.ts) teste seulement la présence de l’objet, et [Axios en bureau](../../front/lib-improba/boot/axios.ts) appelle directement `getBackendConnection`. Compléter les méthodes de fichier avant un essai utilisateur. Si une méthode devient optionnelle, vérifier sa présence au point d’appel. Ne pas simuler un succès pour les fonctions natives absentes. Arrêter la minuterie d’autosave sans capacité de dossier.
- Vérifier le geste utilisateur pour le sélecteur. L’export tabulaire effectue une requête avant le téléchargement. Tester les restrictions de Safari, les noms de fichier, les annulations et les erreurs. Tester la réimportation aux limites autorisées, y compris l’augmentation de taille du base64.

### Identité et données, lots 3, 4 et 9

- En production web, limiter les routes aux besoins de l’application étudiante. Couvrir les parcours locaux de connexion et de réinitialisation ainsi que les [routes utilisateurs](../../api/src/core/users/controllers/user.controller.ts) et d’administration. Réserver la connexion locale au bureau. Ne jamais associer automatiquement un compte existant à un simple nom calculé. Stocker un lien unique vers l’identifiant stable du site et tester deux premières connexions simultanées.
- Le [renouvellement du JWT](../../api/src/general/auth-jwt/services/user-jwt.service.ts) et le [rafraîchissement périodique](../../front/lib-improba/composables/use-auth/index.ts) peuvent prolonger la session. Fixer une échéance absolue et une révocation côté serveur. À la déconnexion, effacer la session et les données de l’écran dans chaque onglet, retirer les en-têtes Axios et ignorer les réponses tardives. Tester le retour sur le poste d’un second étudiant. Vérifier les routes après déconnexion, les liens d’inscription et les erreurs dans le [formulaire actuel](../../front/lib-improba/components/auth/Login.vue).
- Simuler une classe derrière la même adresse IP dès le lot 3. Dix connexions par minute ou 120 requêtes par minute par IP sur l’application peuvent bloquer les utilisateurs légitimes. Distinguer les limites par utilisateur, la protection de la connexion et la charge agrégée, côté site comme côté application.
- Vérifier le quota dans la même transaction que chaque création, y compris les copies de sauvegarde du [remplacement tabulaire](../../api/src/core/observations/services/exchange.service.ts). À 49 chroniques sur 50, deux créations simultanées doivent aboutir à 50, sans lignes orphelines. Tester un échec au milieu d’un import. Préserver les plafonds du bureau, actuellement 300 Mio JSON et 150 Mio de formulaire dans [main.ts](../../api/src/main.ts).
- Inclure les suppressions logiques, les protocoles liés par la chronique et les relevés dans le test de purge. Les [migrations](../../api/config/typeorm.config.ts) sont distinctes. Vérifier les deux moteurs lors de chaque évolution d’une entité partagée. Tester le passage depuis une base bureau existante et le démarrage sur base vierge.

### Vidéo et saisie, lots 5 et 6

- Une vidéo doit rester un objet `File` en mémoire locale. Limiter les échanges de fichiers aux onglets autorisés de la session et de la chronique. Révoquer les URL et libérer les références au remplacement et à la déconnexion. Prototyper le transfert sur les trois navigateurs, avec resélection comme solution de repli.
- Obtenir le verrou avant d’émettre ou de modifier des données. Tant que la synchronisation initiale est incomplète, conserver la lecture seule. Gérer le changement de propriétaire, les fermetures et les signaux des deux côtés. Un verrou navigateur ne couvre pas deux postes, donc définir aussi le traitement des écritures concurrentes sur le serveur.
- Les [boutons](../../front/src/pages/userspace/observation/_components/buttons-side/Index.vue) fournissent déjà une heure aux [relevés](../../front/src/composables/use-observation/use-readings.ts). Échantillonner le temps à la source au clic, en conservant la saisie manuelle et le temps vidéo. Rejouer les seuils du plan, moins de 100 ms d’écart sur 20 minutes, 10 minutes d’onglet masqué sans fermeture intempestive et réintégration en moins de 5 secondes après fermeture réelle.

## Avant toute ouverture

1. Confirmer l’adresse de l’API du site, le parcours d’inscription et les paramètres de connexion en salle. Obtenir l’accord de Sylvain pour les réglages du site et de l’hébergement.
2. Valider le quota proposé de 50 chroniques, les durées de conservation, le texte d’information et le traitement des sauvegardes. Choisir la destination hors hôte, puis prouver la restauration.
3. Sur l’infrastructure cible, partir de 50 sessions simultanées pendant 10 minutes et augmenter par paliers en simulant les connexions groupées de plusieurs classes. Mesurer les refus du site et de l’API, les attentes du pool et les verrous. Viser un temps de réponse sous 300 ms au 95e centile. Revoir la capacité si le résultat l’exige.
4. Valider les paquets bureau et l’isolation des configurations. Le [build Electron](../../front/quasar.config.js) peut embarquer `api/.env`. Séparer les environnements de construction et garder les secrets de service hors de tout paquet.
