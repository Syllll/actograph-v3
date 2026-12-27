# ActoGraph Web

**En ligne sur `https://v3.actograph.io` depuis la version 3.2.0 (25 décembre 2026).** La version web d’ActoGraph V3 partage les écrans du bureau, les calculs et les formats d’échange. L’API NestJS et la base PostgreSQL 18 persistante fonctionnent aussi en local pour le développement. Seul le service externe de comptes est alors simulé. Le bandeau **Mode web** reste en haut de toutes les pages et fenêtres détachées. Il rappelle que la connexion Internet est nécessaire et que les données sont stockées sur le serveur ActoGraph. Le bureau garde sa propre barre de titre. Si le navigateur détecte une coupure, il prévient que les dernières modifications risquent de ne pas être enregistrées. Le retour en ligne ne confirme pas à lui seul un enregistrement. Voir la [revue du plan](plans/20261217-version-web-etudiante-revue.md) et les [conditions de mise en service](deployment.md#version-web).

## Avant de partir sur le terrain

Gardez une connexion Internet pendant toute l’observation. **Les chroniques, protocoles et relevés sont stockés sur le serveur ActoGraph.** Ces deux points figurent sur la page de connexion et dans le rappel à confirmer une fois par session avec **Continuer en ligne**. Le rappel précise que les vidéos restent sur l’appareil. Le bouton d’information du bandeau permet de le relire.

Sans réseau fiable, installez et testez ActoGraph sur le poste avant le départ. Exportez la chronique en `.jchronic`, importez-la dans l’application de bureau et vérifiez son ouverture. Emportez aussi la vidéo si vous changez d’appareil.

## Essayer en local

**Si le poste utilise PostgreSQL 16**, [migrer les données avant le premier démarrage en 18](web-postgres-ops.md#passer-de-postgresql-16-à-18). Si la version web utilise encore SQLite, suivre la [reprise sur un nouveau volume](web-postgres-ops.md#reprendre-une-base-web-sqlite-locale) avant le premier démarrage. La base du bureau ne doit jamais être envoyée à cet outil.

Depuis la racine du dépôt, avec OpenSSL, Docker et Compose v2 disposant de `--wait`, lancer la commande suivante. La première construction télécharge les images et les dépendances. Aucun fichier de configuration local ni compte client n’est nécessaire.

```bash
bash scripts/web/local.sh up
```

1. Ouvrir [ActoGraph en local](http://127.0.0.1:18481/) sur ce même ordinateur. Garder l’adresse en `127.0.0.1` pour que l’origine corresponde à celle des services.
2. Choisir **Utiliser ces identifiants**, puis se connecter. Le compte fictif est `student1@example.test` et le mot de passe est `Test-Local-2026`. Pour essayer la séparation des comptes, utiliser une fenêtre privée et `student2@example.test`. Pour vérifier l’accès professionnel, utiliser `student3@example.test` avec le même mot de passe. Le [site simulé](../e2e/web/mock-site.mjs) accepte les comptes numérotés. Employer uniquement des données fictives.
3. Créer une chronique. Dans le protocole, ajouter une catégorie puis un observable. Passer à l’observation, choisir le chronomètre, démarrer, saisir des relevés et terminer. Contrôler le graphe, les statistiques et l’export dans les téléchargements.
4. Essayer aussi une vidéo du poste. Autoriser les fenêtres auxiliaires pour détacher les boutons, le mini-graphe ou la vidéo. Un navigateur récent avec Web Locks et BroadcastChannel est requis pour la saisie.
5. Se déconnecter avant de quitter un poste partagé. Les exports téléchargés restent sur le disque. Les déplacer ou les retirer selon les règles de la salle.

```bash
bash scripts/web/local.sh ps
bash scripts/web/local.sh stop
bash scripts/web/local.sh start
bash scripts/web/local.sh down
```

Les commandes sont indépendantes. `stop` suspend les services, `start` les reprend et `down` retire les conteneurs en conservant le volume. Après une modification du code ou après `down`, relancer `up`. Le [script](../scripts/web/local.sh) isole le projet `actograph-web-pg-local` et ne lit aucun `.env` applicatif. Il conserve les deux secrets PostgreSQL dans le répertoire d’état utilisateur (`~/.local/state/actograph-web/actograph-web-pg-local` par défaut). Les conserver avec le volume. Les ports de la SPA, de l’API et du faux site sont respectivement `18481`, `13236` et `13801`, liés à la boucle locale. Redéfinir `WEB_PORT`, `WEB_API_PORT` et `WEB_SITE_PORT` ensemble pour toutes les commandes si nécessaire. La configuration locale utilise un secret JWT de test public et des comptes partagés. Ne jamais l’exposer à un réseau ou y conserver de données sensibles.

## Retrouver une chronique

L’accueil affiche les projets et les huit chroniques les plus récemment modifiées. **Nouveau projet** permet de choisir des chroniques du compte. La recherche commune retrouve aussi les projets. Dans **Mes chroniques**, choisissez **Rechercher une chronique** ou **Voir toutes les chroniques**. Saisissez une partie du nom et choisissez le tri par nom, par date de modification ou par date de création. Au clavier, utilisez Tab pour atteindre le titre puis Entrée pour ouvrir la chronique.

Si la liste ne se charge pas, choisissez **Réessayer**. La recherche conserve le texte saisi et le tri. Le message **Aucune chronique trouvée** apparaît uniquement quand le serveur a répondu sans trouver de correspondance.

## Téléphone et tablette

Lorsque la fenêtre web mesure moins de 1 024 pixels CSS de large, la barre de navigation se place en bas. Pour tester le site sur ordinateur, réduire la fenêtre ou émuler un écran tactile dans le navigateur. L’adresse de boucle locale est propre à l’ordinateur qui exécute les services.

- Depuis l’accueil, toucher **Créer** ou **Importer**. Une fois la chronique ouverte, la barre propose **Accueil**, **Protocole**, **Observer**, **Graphe**, **Stats** et **Menu**.
- Dans **Observer**, basculer entre **Plateau** et **Relevés**. Les catégories se rangent automatiquement sans remplacer la disposition enregistrée sur ordinateur. Le lecteur local passe à côté du plateau en paysage si la largeur disponible le permet.
- Dans **Graphe**, basculer entre le dessin et **Réglages**. Les tableaux larges et les réglages détaillés défilent dans leur panneau.
- **Menu** regroupe les actions sur la chronique ouverte, les préférences, l’aide, la confidentialité et la déconnexion.

Ces adaptations concernent le navigateur. L’application [ActoGraph Mobile](../mobile/README.md) possède son propre stockage hors ligne. Les [tests de navigation tactile](../e2e/web/mobile.spec.cjs) couvrent les changements de taille, la création et l’export, et la rotation pendant une observation vidéo. Les vérifier aussi sur appareils physiques avant diffusion.

## Travail et données

| Fonction | Comportement dans le navigateur |
|---|---|
| Accès | Le site authentifie. L’API vérifie son jeton puis délivre une [session propre à l’application](authentification.md#version-web). Une nouvelle connexion avec le même compte remplace la précédente. Le bureau et le site conservent leurs sessions. |
| Droits | Le site vérifie les [droits du compte](comptes-et-licences.md#quel-accès-dans-le-navigateur-) à la connexion. Seul l’accès étudiant affiche un filigrane sur le graphe et une mention sur les statistiques. Le transfert Cloud du bureau, l’activation pro et les commandes de mise à jour sont absents. |
| Chroniques | L’API enregistre les chroniques, protocoles, relevés, réglages et références de vidéo. Le quota par défaut est de 300 chroniques actives, copies et imports compris. Un [quota configuré sur le serveur](web-postgres-ops.md#projets-et-quota) reste en vigueur après la mise à jour. Le navigateur n’écrit aucune sauvegarde périodique dans un dossier du poste. |
| Versions | Le numéro affiché à l’accueil et dans Aide > À propos est celui du tag déployé ; en local, celui de `front/package.json`. L’[historique des versions](features/historique-des-versions.md) montre les seules versions publiées pour le web (cible `web`), embarquées au build. La première est la 3.2.0. |
| [Projets](features/projets.md) | Un lien ne consomme aucune place. L’import `.jproject` crée toutes les chroniques en une transaction et vérifie leur nombre exact sous verrou. Le plafond par défaut est configurable par `WEB_MAX_OBSERVATIONS_PER_USER`. |
| Fichiers | Le [pont web](../front/src/platform/web-bridge/index.ts) utilise le sélecteur du navigateur et les téléchargements. Import `.chronic` v1 et `.jchronic`, export `.jchronic`, échanges CSV/XLSX, graphe PNG et rapport texte. Pour un projet, import et export `.jproject`, graphe SVG ou PNG et tableaux CSV ou Excel. Les données importées transitent vers l’API. Une requête métier est limitée à 25 Mio, encodage compris, sauf le fichier multipart de projet : 25 Mio sur le web (100 Mio sur le bureau), un import à la fois pour tout le serveur et 300 000 relevés au plus. |
| Vidéo | Le contenu reste sur le poste. Une URL blob pointe vers le fichier sélectionné. Les panneaux de la même session peuvent recevoir le fichier localement. Si l’ouverture échoue avant la lecture des métadonnées, le lecteur réessaie une fois sur le poste, puis propose de sélectionner le fichier. Un nom de fichier peut figurer dans la chronique. Après rechargement, sélectionner à nouveau le fichier, y compris pour une chronique venant du bureau. Lors du rechargement du lecteur principal, le navigateur conserve la position en secondes dans l’onglet, avec les identifiants de session et de chronique. |
| Onglets | Un seul onglet principal peut modifier une chronique. Le second permet la consultation et propose de réessayer après fermeture du premier. Les panneaux suivent le propriétaire. Utiliser les commandes de fermeture de l’application et attendre la fin de la synchronisation, surtout si la connexion est instable. Une fermeture brutale peut interrompre des requêtes. |
| Suppression | Exporter les travaux à conserver. Dans les préférences, choisir **Supprimer mes données** et saisir `SUPPRIMER`. Cette opération supprime le profil, les projets et les chroniques de cette application. Le compte du site, ses licences, les fichiers téléchargés et les sauvegardes déjà constituées ont leur propre cycle de vie. Voir [comptes et licences](comptes-et-licences.md). |

## Développement

Le [build Quasar](../front/quasar.config.js) impose un routeur hash en SPA. L’API métier est accessible sur la même origine sous `/api`. Le frontal reçoit `API_URL`, `SITE_URL` et `SITE_API_URL`, ainsi que `WEB_PRIVACY_NOTICE_FR`, `WEB_PRIVACY_NOTICE_EN` et `WEB_PRIVACY_CONTACT`. Ces valeurs sont publiques. Seul le [complément Compose local](../docker/web/docker-compose.local.yml) active `WEB_LOCAL_DEMO`.

L’API utilise `ACTOGRAPH_SITE_API_URL` pour joindre le même service de comptes depuis son conteneur. Elle démarre sans `DEV_ELECTRON` et sans `--subprocess`. Même la chaîne `false` active le mode bureau. En développement hors Docker, les variables du processus peuvent être complétées par `api/.env.web`. L’API web ignore `api/.env`, réservé au bureau. Configurer `DB_TYPE=postgres`, `DB_HOST`, `DB_NAME`, `DB_USERNAME`, `DB_PASSWORD`, un `JWT_SECRET` aléatoire propre à l’instance (32 caractères minimum) et `FRONTEND_URL` égal à l’origine du frontal. Les [migrations du web](../api/migrations/postgres/index.ts) suivent un [cycle de maintenance indépendant du bureau](web-postgresql.md).

## Tests reproductibles

Utiliser Node 20 et Docker. Les tests emploient leurs propres comptes numérotés et peuvent en supprimer les données. Le test de récupération demande GnuPG et Python 3. L’essai de charge facultatif prend dix minutes.

```bash
(cd e2e/web && npm ci --ignore-scripts)
(cd e2e/web && ./node_modules/.bin/playwright install --with-deps chromium firefox webkit)
bash scripts/web/local.sh up
# Scénario des projets seul, puis suite Chromium complète
(cd e2e/web && npm test -- --project=chromium projets.spec.cjs)
(cd e2e/web && npm test -- --project=chromium)
bash e2e/web/postgres.sh
bash e2e/web/backup.sh
# Tous les navigateurs si nécessaire
(cd e2e/web && npm test)
# Essai de charge facultatif sur une pile dédiée
(cd e2e/web && npm run load)
bash scripts/web/local.sh down
```

La [CI web](../.github/workflows/web-ci.yml) d’une pull request se limite à l’essentiel, en tâches parallèles d’environ cinq minutes : code partagé, API, [migrations, reprise et concurrence sur PostgreSQL](../e2e/web/postgres.sh), frontend, tags, parcours dans Chromium et restauration chiffrée. Chromium découvre [projets.spec.cjs](../e2e/web/projets.spec.cjs) avec les autres scénarios hors `@large-video`. Un tag web relance les règles de publication et la sélection `acces session parcours projets` sur les images construites comme en production. La [mesure à 300 chroniques](features/projets.md#mesures) reste facultative et hors CI.

Les essais longs se lancent en local avec les commandes ci-dessus, avant de publier un changement qui touche la vidéo, les fichiers ou la compatibilité entre navigateurs : Firefox, WebKit, vidéo de 1,1 Go et réouverture des fichiers `.jchronic` et `.jproject` de chaque navigateur par le bundle de bureau. GitHub peut aussi les lancer à la demande (onglet Actions, « Web CI », « Run workflow »), jamais automatiquement.

L’essai de charge est séparé. Il vérifie 50 sessions sur la même adresse IP, une écriture toutes les cinq secondes par session et un 95e centile sous 300 ms. Il ne mesure ni le site réel ni les postes de cours. Compléter par les [essais du bureau](plans/20261217-recette-bureau.md) et la recette manuelle de la [revue](plans/20261217-version-web-etudiante-revue.md).

Pour rejouer la comparaison depuis la racine après la compilation du [bundle de l’API](../api/README.md#compiler-et-bundler), utiliser uniquement des exports synthétiques. Le [test du bureau](../api/test/desktop/lifecycle.cjs) crée une base temporaire pour chaque fichier, importe le téléchargement, réexporte et compare nom, mode, protocole, types, dates et relevés.

```bash
for file in e2e/web/test-results/*/export.jchronic; do
  export ACTOGRAPH_WEB_TEST_EXPORT="$PWD/$file"
  (cd api && yarn test:desktop --bundle)
done
unset ACTOGRAPH_WEB_TEST_EXPORT
```


### Vidéo locale

Ces essais ne tournent pas à chaque pull request. Chaque navigateur doit décoder le MP4 synthétique dont les images commencent au-delà de 1 Gio et vérifier les déplacements à 1 et 9 secondes. Un second scénario contrôle le détachement, le retour dans la fenêtre principale et la resélection après rechargement. Les deux contrôlent l’absence d’envoi de la vidéo.

Sur les machines Linux hébergées de GitHub, WebKit peut signaler `MediaError 4` après plusieurs ouvertures du fichier synthétique de 1,1 Go. Pour le second scénario uniquement, la CI à la demande utilise le MP4 original sans remplissage dans WebKit. Chromium et Firefox conservent les 1,1 Go pour les deux scénarios. En local, le scénario complet sur le grand fichier reste celui par défaut pour les trois moteurs. Pour le rejouer, lancer `npm test -- --grep @large-video` depuis `e2e/web` avec la pile locale active.
