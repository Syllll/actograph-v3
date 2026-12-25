# Migrer les données web de SQLite vers PostgreSQL 18

Cette procédure concerne une ancienne instance web d’ActoGraph qui possède déjà des données. Elle transfère les identités du site, profils, licences, chroniques, protocoles, graphes et relevés, y compris les lignes supprimées logiquement. Elle conserve les identifiants, les relations, les ordres des relevés et les horodatages. Les données relatives aux vidéos restent des références. Les utilisateurs devront se reconnecter au site après la bascule, car les sessions SQLite sont écartées.

## Préparer la copie et la cible

1. Répéter la procédure sur une base PostgreSQL 18 dédiée à l’essai. Préparer une fenêtre de maintenance pour la bascule et suspendre les accès en écriture à l’ancienne API avant sa dernière sauvegarde. Arrêter cette API dès la sauvegarde terminée et conserver son image, sa configuration et son volume SQLite jusqu’à la fin de la période de retour arrière.
2. Fournir une copie SQLite web autonome produite par l’API de sauvegarde SQLite. Par exemple, l’ancienne image web fournit `snapshot.cjs`, qui écrit la copie binaire sur sa sortie standard. Une simple copie du fichier principal d’une base ouverte en mode WAL peut omettre des transactions. Déchiffrer et décompresser, si nécessaire, dans un répertoire privé. Le script refuse un fichier accompagné d’un journal SQLite, une base bureau et un historique de migrations différent des migrations web SQLite attendues. Il ouvre une copie de travail privée et laisse le fichier fourni intact.
3. Créer une base PostgreSQL 18 dédiée à la reprise et y appliquer les migrations TypeORM avec le rôle propriétaire du schéma `public`. Le script cible le schéma initial `WebPostgres1797510000000`. Utiliser pour la reprise une révision de l’API dont la liste des migrations PostgreSQL se limite à cette migration, puis faire évoluer la base importée avec les migrations suivantes. `scripts/web/import-sqlite.sh` le fait lui-même avec `node scripts/migrate-web-sqlite.cjs --init-target dist`, qui n’applique que cette première migration ; l’API applique les suivantes à son démarrage. À la main, sur l’image API compilée, lancer cette même commande avec les variables de connexion de l’API web et `DB_TYPE=postgres` dans l’environnement. Garder l’API arrêtée pendant le transfert. Son démarrage crée des exemples dans les tables métier, et le script exige que ces tables soient vides.

## Simuler puis appliquer

Avec Compose, le script local permet de faire un essai sur un nouveau projet et applique lui-même les migrations seules. Utiliser uniquement des données fictives pour cet essai. Pour préparer le serveur et déclencher la bascule, suivre la [procédure de déploiement web](deployment.md#version-web).

```bash
export WEB_LOCAL_PROJECT=actograph-web-pg-local-reprise-essai
bash scripts/web/local.sh db
bash scripts/web/local.sh import-sqlite /reprise/web-snapshot.db --dry-run
bash scripts/web/local.sh import-sqlite /reprise/web-snapshot.db --apply
```

Le script Node.js peut également être exécuté directement depuis le répertoire `api` avec Node.js 20 et les dépendances de l’API installées. Renseigner `PGHOST`, `PGPORT` (5432 par défaut), `PGUSER` et les identifiants PostgreSQL via `PGPASSFILE` ou `PGPASSWORD`. Passer le nom de la base explicitement. Dans un conteneur ponctuel, rejoindre le réseau du service PostgreSQL et monter la copie SQLite en lecture seule. L’outil lit ses paramètres de connexion dans l’environnement PostgreSQL.

```bash
node scripts/migrate-web-sqlite.cjs --source /reprise/web-snapshot.db \
  --target-database actograph --dry-run

node scripts/migrate-web-sqlite.cjs --source /reprise/web-snapshot.db \
  --target-database actograph --apply
```

La simulation exécute les insertions, les vérifications et la remise à niveau des séquences dans une transaction qui est ensuite annulée. Les deux modes comparent toutes les colonnes des lignes transférées avant la fin de la transaction et affichent les décomptes par table. Sur erreur, PostgreSQL annule les écritures et les changements de séquences. Si la connexion est perdue lors de la validation, vérifier les décomptes sur la cible avant tout nouvel essai. Une nouvelle exécution refuse toute cible déjà peuplée.

Le mode `--apply` valide la transaction après ces contrôles. Chaque séquence repart au-dessus du plus grand identifiant enregistré, y compris l’historique d’allocation de SQLite pour les lignes déjà supprimées. Sauvegarder la nouvelle base, puis démarrer l’API sur PostgreSQL. Vérifier la connexion d’un compte témoin, l’accès à une chronique existante et son export avant de rouvrir le service.

## Retour arrière

Avant la réouverture, conserver la cible PostgreSQL pour le diagnostic et reprendre l’ancienne version web avec son volume SQLite original et sa configuration. Remettre le frontal ou le proxy sur cette version après les contrôles d’accès. Les écritures effectuées sur PostgreSQL après la réouverture ne sont pas reportées vers SQLite. Si la réouverture a déjà eu lieu, remettre le service en maintenance et sauvegarder PostgreSQL avant de décider du traitement des nouvelles écritures. Restaurer un ancien instantané SQLite peut aussi rétablir des sessions de cet instantané. Invalider les sessions avant de réexposer l’ancienne instance.
