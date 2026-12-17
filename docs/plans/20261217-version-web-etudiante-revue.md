# ActoGraph Étudiant en ligne, revue du plan du 17 décembre 2026

Cette revue complète le plan de Sylvain Meylan révisé avec Claude (Fable), `20261217-version-web-etudiante-Sylvain-Meylan.md`, base `591a573`. Elle conserve ses numéros de décision et de lot. Le document source est conservé localement. Le [guide web](../web.md) distingue les fonctions disponibles de la cible. [ActoGraph Recette](20261217-recette-bureau.md) fait l’objet d’un plan bureau indépendant.

## Décisions du 17 décembre

| Décision | Choix | Incidence |
|---|---|---|
| D1 | Compte actograph.io existant | Le site authentifie. L’application ouvre sa propre session. Toute session web donne l’accès étudiant, y compris pour un client payant. |
| D2 | SQLite, une seule instance d’API métier | Une base dédiée sur volume persistant. Mesurer la charge et les conflits d’écriture avant toute décision de changer de moteur. |
| D3 | Lecture de la vidéo exclusivement locale | Aucun envoi de contenu vidéo. Le navigateur doit redemander le fichier après perte d’accès. |
| D4 | Application sur `https://v3.actograph.io` | Recommandation retenue pour le routage, `/api` sur la même origine, derrière Apache. L’API du site d’identification reste distincte. |

La V3 conserve **un seul frontend métier**. L’expérience de saisie ponctuelle séparée est écartée. Son scénario de vérification reste utile au lot 2, exporter une chronique depuis le navigateur, la rouvrir dans l’API du bureau sur une base vierge, puis comparer protocole, types, dates et relevés. Un second routeur ou un second format créerait une divergence inutile.

Le site, le cloud de transfert du bureau, les licences pro en ligne, la gestion des classes et le mobile sont hors de ce chantier. Le nom de domaine choisi ne vaut pas autorisation de changer les DNS, le site ou le serveur. Conserver une branche et une revue par lot. Aucune publication au moyen des tags bureau ou mobile.

## Ordre et preuves attendues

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

## Corrections à apporter à l’exécution du plan

### Démarrage et fichiers, lots 1 et 2

- Le [démarrage partagé](../../front/lib-improba/composables/use-improba-init.ts) reconstruisait la route depuis le chemin HTTP avant l’installation du garde. La SPA doit laisser le routeur lire le hash pour conserver l’écran cible au rechargement. Protéger également les deux [routes de panneaux](../../front/src/router/routes.ts).
- Quasar peut charger plusieurs modules de boot en parallèle avant d’exécuter leurs fonctions. Installer le pont avant le démarrage des services, puis lire ses capacités à l’usage. Ne pas dépendre de l’ordre d’évaluation des imports.
- L’[échange tabulaire](../../front/src/services/observations/tabular-exchange.service.ts) teste seulement la présence de l’objet, et [Axios en bureau](../../front/lib-improba/boot/axios.ts) appelle directement `getBackendConnection`. Compléter les méthodes de fichier avant un essai utilisateur. Si une méthode devient optionnelle, vérifier sa présence au point d’appel. Ne pas simuler un succès pour les fonctions natives absentes. Arrêter la minuterie d’autosave sans capacité de dossier.
- Vérifier le geste utilisateur pour le sélecteur. L’export tabulaire effectue une requête avant le téléchargement. Tester les restrictions de Safari, les noms de fichier, les annulations et les erreurs. Tester la réimportation aux limites autorisées, y compris l’augmentation de taille du base64.

### Identité et données, lots 3, 4 et 9

- En production web, limiter les routes aux besoins de l’application étudiante. Couvrir les parcours locaux de connexion et de réinitialisation ainsi que les [routes utilisateurs](../../api/src/core/users/controllers/user.controller.ts) et d’administration. Réserver la connexion locale au développement explicitement configuré. Ne jamais associer automatiquement un compte existant à un simple nom calculé. Stocker un lien unique vers l’identifiant stable du site et tester deux premières connexions simultanées.
- Le [renouvellement du JWT](../../api/src/general/auth-jwt/services/user-jwt.service.ts) et le [rafraîchissement périodique](../../front/lib-improba/composables/use-auth/index.ts) peuvent prolonger la session. Fixer une échéance absolue et une révocation côté serveur. À la déconnexion, effacer la session et les données de l’écran dans chaque onglet, retirer les en-têtes Axios et ignorer les réponses tardives. Tester le retour sur le poste d’un second étudiant. Vérifier les routes après déconnexion, les liens d’inscription et les erreurs dans le [formulaire actuel](../../front/lib-improba/components/auth/Login.vue).
- Simuler une classe derrière la même adresse IP dès le lot 3. Dix connexions par minute ou 120 requêtes par minute par IP sur l’application peuvent bloquer les utilisateurs légitimes. Distinguer les limites par utilisateur, la protection de la connexion et la charge agrégée, côté site comme côté application.
- Vérifier le quota dans la même transaction que chaque création, y compris les copies de sauvegarde du [remplacement tabulaire](../../api/src/core/observations/services/exchange.service.ts). À 49 chroniques sur 50, deux créations simultanées doivent aboutir à 50, sans lignes orphelines. Tester un échec au milieu d’un import. Préserver les plafonds du bureau, actuellement 300 Mio JSON et 150 Mio de formulaire dans [main.ts](../../api/src/main.ts).
- Inclure les suppressions logiques, les protocoles liés par la chronique et les relevés dans le test de purge. Les [migrations SQLite](../../api/config/typeorm.config.ts) peuvent affecter les deux cibles. Tester le passage depuis une base bureau existante et le démarrage sur base vierge.

### Vidéo et saisie, lots 5 et 6

- Une vidéo doit rester un objet `File` en mémoire locale. Limiter les échanges de fichiers aux onglets autorisés de la session et de la chronique. Révoquer les URL et libérer les références au remplacement et à la déconnexion. Prototyper le transfert sur les trois navigateurs, avec resélection comme solution de repli.
- Obtenir le verrou avant d’émettre ou de modifier des données. Tant que la synchronisation initiale est incomplète, conserver la lecture seule. Gérer le changement de propriétaire, les fermetures et les signaux des deux côtés. Un verrou navigateur ne couvre pas deux postes, donc définir aussi le traitement des écritures concurrentes sur le serveur.
- Les [boutons](../../front/src/pages/userspace/observation/_components/buttons-side/Index.vue) fournissent déjà une heure aux [relevés](../../front/src/composables/use-observation/use-readings.ts). Échantillonner le temps à la source au clic, en conservant la saisie manuelle et le temps vidéo. Rejouer les seuils du plan, moins de 100 ms d’écart sur 20 minutes, 10 minutes d’onglet masqué sans fermeture intempestive et réintégration en moins de 5 secondes après fermeture réelle.

## Avant toute ouverture

1. Confirmer l’adresse de l’API du site, le parcours d’inscription et les paramètres de connexion en salle. Obtenir l’accord de Sylvain pour les réglages du site et de l’hébergement.
2. Valider le quota proposé de 50 chroniques, les durées de conservation, le texte d’information et le traitement des sauvegardes. Choisir la destination hors hôte, puis prouver la restauration.
3. Rejouer sur l’environnement isolé 50 sessions simultanées pendant 10 minutes. Viser un temps de réponse sous 300 ms au 95e centile, sans erreur de verrou SQLite. Revoir la capacité si le résultat l’exige.
4. Valider les paquets bureau et l’isolation des configurations. Le [build Electron](../../front/quasar.config.js) peut embarquer `api/.env`. Séparer les environnements de construction et garder les secrets de service hors de tout paquet.
