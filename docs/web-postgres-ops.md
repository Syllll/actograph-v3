# PostgreSQL pour ActoGraph web

Les déploiements web utilisent PostgreSQL 18 et le compte applicatif `actograph`, propriétaire de la base `actograph`. Le rôle ne peut pas créer de rôle ni de base. PostgreSQL est accessible sur un réseau Docker interne. L'API et le frontal conservent leurs ports en boucle locale. Le client Electron continue d'utiliser SQLite.

## Préparer les secrets du serveur

Dans le dossier privé du canal, sous le compte de service, générer deux mots de passe distincts.

```bash
umask 077
openssl rand -hex 32 > postgres-app.password
openssl rand -hex 32 > postgres-admin.password
```

Configurer les chemins absolus dans `server.env` avec `DB_PASSWORD_FILE` et `POSTGRES_ADMIN_PASSWORD_FILE`. Ces fichiers et `server.env` doivent appartenir au compte de service et avoir le mode `600` ou `400`. Conserver les fichiers hors des révisions et sauvegarder leurs secrets séparément des archives. Régler `DB_POOL_SIZE` entre 1 et 50 si les mesures justifient un réglage. La valeur par défaut est 10. Les mots de passe initialisent le cluster à sa création. Pour une rotation, changer également le mot de passe du rôle dans PostgreSQL et redémarrer les services concernés avec le secret correspondant.

Le volume du canal est `actograph-web-test_postgres18-data` ou `actograph-web-prod_postgres18-data`. Une première installation vide requiert `allow-first-start` dans le dossier du canal. Le script refuse cette initialisation si une révision, un volume PostgreSQL ou le volume SQLite du canal existe déjà. Après un premier démarrage réussi, `postgres-ready` consigne le volume actif. Utiliser `deploy-server.sh TAG config` pour valider la configuration hors ligne.

## Passer de PostgreSQL 16 à 18

Seules les installations web qui utilisent déjà PostgreSQL 16 ont besoin de cette opération. La version 18 de [l’image officielle](https://github.com/docker-library/docs/blob/master/postgres/README.md#pgdata) monte le volume dans `/var/lib/postgresql` et crée le cluster dans `18/docker`. La version 16 montait directement `/var/lib/postgresql/data`. Utiliser une [sauvegarde logique et une restauration](https://www.postgresql.org/docs/18/upgrading.html) sur un volume neuf. Garder les anciennes images, la révision applicative, les secrets et le volume 16. Les migrations TypeORM continuent à partir du registre restauré.

### Installation locale

Répéter la restauration sur une copie isolée avant la bascule. Conserver les mêmes variables de projet, ports et répertoire d’état qu’en 16. La base 16 doit encore tourner. Si l’installation est arrêtée, la relancer avec sa révision précédente. Pour la sauvegarde, définir `WEB_BACKUP_DEST` vers un dossier privé absolu dédié qui contient le témoin `.actograph-backups` et `WEB_BACKUP_RECIPIENT` avec l’empreinte complète de la clé GnuPG. La restauration requiert la clé privée correspondante.

Depuis la nouvelle révision, construire les images en avance. Fermer les onglets, arrêter les écritures et laisser la base 16 active pour la copie finale.

```bash
bash scripts/web/local.sh build
bash scripts/web/local.sh stop-app
bash scripts/web/local.sh psql -c 'SHOW server_version'
bash scripts/web/local.sh backup
```

Vérifier la sauvegarde puis définir `archive` avec son chemin absolu dans le sous-répertoire du projet. La commande de restauration refuse une API active et tout volume cible existant. Elle vérifie la base restaurée puis inscrit le nom du volume dans `postgres18-ready` dans le répertoire d’état. La commande `db` remplace ensuite le conteneur PostgreSQL sans effacer l’ancien volume.

```bash
bash scripts/web/local.sh restore-pg16 "$archive"
bash scripts/web/local.sh db
bash scripts/web/local.sh psql -c 'SHOW server_version'
bash scripts/web/local.sh psql -c 'SELECT count(*) FROM web_sessions'
```

Comparer les tables et les valeurs des séquences avec la source avant de rouvrir l’application. Les sessions restent vides. En cas d’écart, conserver les deux volumes pour diagnostic. Après validation, lancer `bash scripts/web/local.sh up` puis vérifier une connexion, une chronique, une écriture et un export. Le volume local du projet par défaut est `actograph-web-pg-local_postgres18-data`. Un ancien volume `actograph-web-pg-local_postgres-data` empêche une initialisation vide en l’absence du témoin de reprise.

### Canal test ou production

Suspendre le trafic, les écritures et la sauvegarde planifiée. Sauvegarder avec **la révision 16 encore active** et conserver sa configuration. Depuis la nouvelle révision, [restaurer l’archive chiffrée](#sauvegarder-et-restaurer-postgresql) dans un volume `actograph-recovery-NOM`, comparer les données puis sélectionner et autoriser ce volume comme décrit ci-dessous. Le contrôle de montage refuse le chemin de la version 16. Reprendre le trafic et les sauvegardes après validation de la nouvelle base.

Avant toute nouvelle écriture, un retour arrière consiste à arrêter les services 18 et à relancer la révision précédente avec ses secrets et son volume 16. Après reprise des écritures, réconcilier les nouvelles données avant tout retour arrière.

## Reprendre une base web SQLite locale

Le projet `actograph-web-pg-local` a un volume et des secrets dédiés. Pour faire un nouvel essai isolé, définir `WEB_LOCAL_PROJECT` avec un suffixe à ce nom, par exemple `actograph-web-pg-local-reprise`. Lorsque la version web SQLite utilise encore les ports par défaut, définir d'autres ports pour toutes les commandes du projet PostgreSQL. `down` conserve le volume PostgreSQL et son état local. Garder `actograph-web-local_sqlite` intact.

Exemple depuis la racine du dépôt, avec l'ancienne API encore disponible.

```bash
export WEB_PORT=18483 WEB_API_PORT=13238 WEB_SITE_PORT=13803
umask 077
snapshot=$(mktemp /tmp/actograph-legacy.XXXXXXXX)
docker exec actograph-web-local-actograph-web-api-1 node snapshot.cjs > "$snapshot"
bash scripts/web/local.sh db
bash scripts/web/local.sh import-sqlite "$snapshot" --dry-run
bash scripts/web/local.sh import-sqlite "$snapshot" --apply
bash scripts/web/local.sh up
```

`db` démarre uniquement PostgreSQL. L'import crée la première version du schéma, la seule qu'il sache remplir, puis contrôle et transfère les données. L'API applique les migrations suivantes à son premier démarrage. Ne pas lancer `migration:run` sur la cible avant le transfert : il serait refusé. Le test à blanc annule les écritures de données et conserve le schéma initialisé. Utiliser une nouvelle base cible pour recommencer après un transfert réussi. Les sessions SQLite ne sont pas reprises. Après vérification des comptes et des chroniques, retirer le fichier de travail privé. Pour conserver le dernier état de l'ancienne version web, suspendre les écritures avant de prendre le point de reprise final.

## Basculer un canal SQLite existant

1. Prévoir une fenêtre de maintenance, suspendre les écritures et le timer de sauvegarde, puis effectuer une sauvegarde chiffrée depuis la révision SQLite active. Vérifier la copie hors hôte. Prélever aussi une copie SQLite autonome avec `node snapshot.cjs` dans l'ancien conteneur API et la garder dans un fichier privé. Conserver le volume SQLite et les images de l'ancienne révision.
2. Arrêter l'API du canal. Depuis la révision PostgreSQL préparée dans un dossier de livraison, exécuter les commandes ci-dessous avec le tag de ce canal et le chemin de la copie autonome. Vérifier la sortie du test à blanc avant d'appliquer. `prepare-postgres` ne démarre que PostgreSQL. Le transfert doit précéder le premier lancement de NestJS, qui initialise les exemples.

```bash
bash scripts/web/deploy-server.sh "$tag" config
bash scripts/web/deploy-server.sh "$tag" prepare-postgres
bash scripts/web/deploy-server.sh "$tag" import-sqlite "$snapshot" --dry-run
bash scripts/web/deploy-server.sh "$tag" import-sqlite "$snapshot" --apply
```

3. Inscrire le nom exact du volume vérifié sur une ligne dans `allow-postgres-cutover`, dans le dossier du canal. Exécuter `bash scripts/web/deploy-server.sh "$tag"`. Le script vérifie le volume monté, sauvegarde PostgreSQL hors hôte, puis démarre l'API et le frontal. Après les contrôles HTTP, il met à jour le pointeur de révision et retire l'autorisation ponctuelle.
4. Vérifier les comptes et les chroniques, tester une écriture et un redémarrage, puis relancer le timer et rouvrir le trafic. Retirer la copie SQLite intermédiaire privée quand elle n'est plus nécessaire. En cas d'échec avant la reprise des écritures, l'ancienne révision et son volume SQLite restent disponibles. Après reprise, intégrer les écritures PostgreSQL à toute décision de retour arrière.

## Projets et quota

Le transfert historique SQLite web s’arrête au dernier schéma web SQLite, antérieur aux projets. Garder la première migration PostgreSQL seule pour ce transfert, puis laisser l’API créer les tables de projets. Une base de bureau ne suit pas ce chemin. Utiliser le [fichier de projet](features/projets.md) pour déplacer un ensemble de chroniques.

La valeur par défaut de `WEB_MAX_OBSERVATIONS_PER_USER` est 300. Sur une installation existante, une valeur explicite de 50 continue à s’appliquer tant que le fichier d’environnement la fixe. Un fichier de projet est limité à 25 Mio sur le web : le nginx du conteneur frontal accepte 26 Mio et un Apache de 26 Mio (`LimitRequestBody 27262976`) suffit, sans réglage particulier pour les projets. Une valeur explicite `WEB_MAX_OBSERVATIONS_PER_USER=50` dans le fichier d’environnement du serveur reste à 50 : la passer à 300 est une action manuelle, aucune étape automatique ne le fait.

## Sauvegarder et restaurer PostgreSQL

Les sauvegardes complètes incluent les deux tables de projets et leur séquence. Le contrôle de restauration vérifie les deux tables si le registre contient `WebProjects1798160000000`. Les sauvegardes antérieures restent acceptées.

`deploy-server.sh TAG backup` et `backup-current.sh CANAL` vérifient la base active et créent un `pg_dump` au format personnalisé. GnuPG chiffre le flux avant son écriture dans `WEB_BACKUP_DEST`. Les données de `web_sessions` sont exclues de la sauvegarde et le script de restauration efface aussi les sessions éventuellement présentes dans une ancienne archive. Les accès des applications d’IA (`oauth_*`), leurs tickets de confirmation et leurs fichiers temporaires (`mcp_confirmations`, `mcp_files`) suivent la même règle. Après une restauration, plus aucune application n’a donc d’accès : chaque utilisateur doit reconnecter les siennes. La fonction est aussi éteinte pour qui l’avait rallumée lui-même, car une coupure postérieure à la copie n’y figure pas. Qui n’avait jamais choisi la retrouve allumée, sans application connectée. La rotation des `.pg.dump.gpg` conserve les copies des dernières 24 heures puis les points quotidiens et hebdomadaires habituels. Les copies SQLite historiques `.db.gz.gpg` conservent leur procédure existante.

Suspendre les écritures et le timer, puis conserver le volume à remplacer. Identifier la dernière sauvegarde saine et sa révision. Sur une machine de récupération de confiance, fournir la clé privée GnuPG et les deux secrets PostgreSQL du canal qui utilisera la restauration.

```bash
bash scripts/web/restore-postgres.sh /chemin/copie.pg.dump.gpg actograph-recovery-exercice \
  /chemin/postgres-app.password /chemin/postgres-admin.password
```

Le script restaure en transaction dans un conteneur PostgreSQL 18 sans réseau et vérifie les tables de l'application. Il refuse un volume déjà présent et supprime le volume qu'il vient de créer en cas d'échec. Le volume restauré reste isolé jusqu'à sa sélection dans la configuration du canal. Vérifier les comptes et les chroniques dans un environnement isolé avec les images de la révision correspondante, puis réappliquer les suppressions postérieures et confirmer que la table des sessions est vide avant de rouvrir le service.

Pour remettre ce volume en service, restaurer sur l'hôte cible ou y transférer le volume, en conservant son nom de récupération. Renseigner ce nom dans `WEB_PG_VOLUME` et dans `allow-postgres-cutover`, puis exécuter `prepare-postgres` avec l'API du canal arrêtée. Après vérification du volume monté, contrôler que le nombre de sessions est nul avant réouverture. Si le volume a servi à la recette, invalider aussi les sessions de vérification avant la reprise.

```bash
docker exec "actograph-web-$channel-postgres-1" /opt/actograph/postgres-client.sh \
  psql --no-psqlrc --set ON_ERROR_STOP=1 -c 'SELECT count(*) FROM web_sessions'
```

Livrer la dernière révision compatible avec le schéma enregistré dans la sauvegarde. Vérifier le trafic, les écritures, la persistance et la sauvegarde avant de reprendre l'exploitation.
