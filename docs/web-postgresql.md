# Maintenir les données d’ActoGraph web

La décision D2 du plan a évolué. Plusieurs classes peuvent commencer ensemble et produire des écritures simultanées. La version web utilise **PostgreSQL 18**. Chaque installation de bureau conserve SQLite et fonctionne hors ligne. Le mobile natif conserve son stockage actuel. Les classes décrivent un usage, le logiciel ne crée pas de groupes pédagogiques ou de droits d’enseignant.

Pour une installation PostgreSQL 16, [suivre la procédure de migration vers la version 18](web-postgres-ops.md#passer-de-postgresql-16-à-18). Les autres points d’entrée sont le [démarrage local](web.md), la [reprise des données de la première version web SQLite](migration-donnees-web.md) et la [sauvegarde et restauration par canal](web-postgres-ops.md).

## Ce qui reste commun

Les écrans, services métier NestJS, entités TypeORM et fichiers `.jchronic` restent partagés. La [configuration](../api/config/typeorm.config.ts) choisit le pilote avant le démarrage. Il n’y a ni écriture simultanée dans deux bases, ni repli automatique vers un autre moteur si une connexion échoue. Une base de bureau ne sert jamais de base web.

| Changement | Emplacement et contrôle |
|---|---|
| Champ ou relation métier | Adapter les entités et les DTO, les services, les deux migrations si nécessaire, les imports et les exports. Vérifier la réouverture sur le bureau. |
| Évolution du bureau | Ajouter un fichier à la racine de `api/migrations/` puis exécuter `yarn generate:indexes` depuis `api/`. Utiliser `DEV_ELECTRON=true` avec le CLI sur une copie de travail. |
| Évolution du web | Ajouter une migration horodatée à `api/migrations/postgres/` puis sa classe dans le [registre explicite](../api/migrations/postgres/index.ts). Les changements de pilotes et les nouveaux types SQL se vérifient sur un vrai PostgreSQL. |
| Reprise de l’ancienne version web SQLite | Utiliser le [transfert hors ligne](../api/scripts/migrate-web-sqlite.cjs) sur une copie autonome. La première version PostgreSQL est le point d’entrée pour la reprise. Appliquer les migrations suivantes ensuite. Conserver intacte la source SQLite. |

La migration `WebProjects1798160000000` ajoute `projects` et `project_members` sans réécrire les tables existantes. Le propriétaire de la base crée les tables, les index et la séquence de `projects.id` avec ses droits habituels. Le retour arrière supprime les projets et leurs liens, en conservant toutes les chroniques. La suppression de compte, y compris par rétention, efface les projets avant les chroniques. Le [contrat des projets](features/projets.md) précise les verrous et les révisions. Le client et le serveur PostgreSQL fonctionnent en UTC pour préserver les deux instants d’une heure civile répétée. Le fuseau d’affichage appartient à la chronique.

## Procédure pour faire évoluer le schéma

1. **Préparer.** Ne pas modifier une migration déjà livrée. Choisir un horodatage unique et croissant. Décrire les lignes existantes concernées, les contraintes, les index, le coût des verrous et le retour arrière. Conserver `synchronize: false`. Le [CLI TypeORM](../api/config/migrations.config.ts) n’applique rien à l’initialisation. Sur le web, `yarn typeorm:cli-with-configs migration:show` montre l’état de la base configurée.
2. **Ajouter avant de retirer.** Commencer par une évolution compatible avec l’ancienne API. Pour un renommage, ajouter la nouvelle colonne, remplir les données existantes par lots contrôlés puis basculer les lectures. Supprimer l’ancienne colonne dans une livraison ultérieure après la période de retour arrière. Déporter les longues reprises et les opérations non transactionnelles hors du démarrage de l’API.
3. **Vérifier sur des copies isolées.** Depuis la racine, après construction de `packages/core` et installation de `api` avec Node 20, exécuter les commandes ci-dessous. Le test PostgreSQL crée son propre conteneur temporaire. Il contrôle le registre, rejoue le transfert, vérifie les anciens relevés après migration et demande une seconde exécution sans modification. La suite des sessions repart sur une base vide.
4. **Livrer en test.** Vérifier les sauvegardes et restaurer une copie dans un volume neuf. Arrêter les écritures pendant une évolution incompatible. Le script de livraison verrouille le canal et l’unique API applique les migrations au démarrage. Contrôler `migrations_typeorm`, la connexion de deux comptes distincts, le quota, les écritures, l’export et la suppression. Vérifier le résultat après redémarrage avant d’envisager la production.
5. **Revenir en arrière si nécessaire.** Une migration échouée exige de vérifier l’état réel de la transaction et du schéma. Relancer le binaire précédent seulement si ce schéma lui est compatible. Sinon, corriger en avant ou restaurer le volume vérifié avec la version correspondante. Conserver le volume défaillant et traiter les écritures et les demandes d’effacement intervenues après la sauvegarde. La migration initiale a un `down` destructif, réservé aux bases jetables.

```bash
(cd api && yarn generate:indexes && yarn lint && yarn test --runInBand)
bash e2e/web/postgres.sh
bash e2e/web/backup.sh
```

Le [contrôle de schéma](../api/test/web/postgres.cjs) compare les entités communes à PostgreSQL sans exécuter le SQL proposé. Il attend précisément quatre index de propriété ou de chronologie et six contraintes `CHECK` propres à PostgreSQL que TypeORM proposerait de retirer. Examiner tout nouvel écart. Vérifier séparément les tables web écrites en SQL, les séquences et les index qui ne sont pas décrits par les entités. La [CI](../.github/workflows/web-ci.yml) vérifie aussi, à la demande, l’ouverture des exports du navigateur par l’API SQLite du bureau.

## Contrat des requêtes

- Le [garde web](../api/src/core/users/guards/web-route.guard.ts) refuse les routes sans garde JWT. Seuls la santé, l’échange de jeton du site et le renouvellement sont déclarés publics. L’échange et le renouvellement vérifient leurs propres jetons. Le rôle du site ne donne pas de droits supplémentaires dans l’application.
- L’API vérifie la session en base, le rôle et la propriété des ressources. Filtrer par l’identité authentifiée y compris pour les listes, copies, exports et actions sur plusieurs lignes. Vérifier les deux sens d’accès entre deux comptes dans les [tests métier](../api/src/core/observations/services/web-observations.spec.ts). Un identifiant de ressource seul ne justifie aucun accès.
- Lier les valeurs SQL avec les paramètres du pilote. Pour un nom de colonne ou une relation, imposer une liste autorisée. Les [requêtes de comptes](../api/src/core/security/repositories/web-account.repository.ts) centralisent le SQL lié aux identités. Le tri paginé se termine sur une clé déterministe.
- Pour toute écriture qui utilise plusieurs verrous, prendre dans l’ordre ceux de l’identité, du propriétaire puis des chroniques, en ordonnant les identifiants. Effectuer le contrôle de quota et la création dans la même transaction. Relire les données après attente et annuler tout le lot si une ligne est invalide. Voir les [verrous PostgreSQL](https://www.postgresql.org/docs/18/explicit-locking.html).
- Les [règles HTTP](../api/src/web-http.ts) vérifient l’origine lorsqu’elle est fournie, filtrent les types de contenu, plafonnent les corps et masquent les détails des erreurs SQL. Le mandataire de confiance doit remplacer les en-têtes de provenance. Ne jamais journaliser de jeton, de mot de passe, de contenu d’une chronique ou de paramètres SQL. Voir les [recommandations REST de l’OWASP](https://cheatsheetseries.owasp.org/cheatsheets/REST_Security_Cheat_Sheet.html).

## Exploitation et capacité

Un seul processus NestJS est prévu aujourd’hui. Le pool contient jusqu’à 10 connexions par défaut, configurables entre 1 et 50. Une connexion PostgreSQL n’est pas réservée à un utilisateur. L’instance Compose isole la base sur un réseau interne et ne publie aucun port PostgreSQL. Le rôle applicatif est propriétaire de la base pour les migrations. Il n’a pas les droits de superutilisateur. Pour une base distante, activer `DB_SSL=true` et fournir si nécessaire le certificat de l’autorité en PEM dans `DB_SSLCERT`. Ne jamais désactiver la vérification du certificat.

| Quand | Contrôle d’exploitation |
|---|---|
| Avant ouverture | Mesurer par paliers plusieurs classes derrière une même IP. Inclure la connexion au site, la saisie simultanée, les imports et les exports. Relever les temps aux 95e et 99e centiles, les échecs, les HTTP 429 et les attentes de connexion. La limite initiale de 180 échanges de connexion par minute et par IP est à confronter à cet usage. |
| En service | Surveiller les requêtes lentes, les verrous, les transactions longues, les connexions disponibles, le disque, la mémoire et l’âge de la dernière copie. Définir les alertes, la perte de données maximale acceptable et le délai de reprise avant de choisir la fréquence des sauvegardes. |
| Lors des mises à jour | Qualifier les nouvelles images PostgreSQL 18 et les dépendances sur le canal test. Vérifier les notes de version, la restauration, les migrations et la compatibilité des exports. Le pilote `pg` est fixé en version 8. Son avertissement lors de la comparaison TypeORM du schéma impose de revalider cette opération avant de passer à la version majeure suivante. |
| Avant une nouvelle version majeure de PostgreSQL | Préparer une nouvelle instance et répéter une [restauration logique](https://www.postgresql.org/docs/18/backup-dump.html) avec les outils compatibles, ou qualifier `pg_upgrade`. Adapter aussi les contrôles de version des scripts. Garder l’ancien volume isolé. |
| Avant plusieurs instances API | Mutualiser les compteurs de débit, sortir les migrations du démarrage des réplicas, coordonner les tâches périodiques et dimensionner la somme des pools en gardant de la capacité pour la maintenance. Séparer alors le rôle de migration du rôle de service. |

Ces contrôles de capacité et d’exploitation sont à mettre en place sur l’infrastructure retenue. La recette locale avec le site simulé ne valide pas ses limites, ses sauvegardes distantes ou sa disponibilité.
