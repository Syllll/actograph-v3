# Authentification

Sur le bureau, le **JWT de l'API locale** donne accès aux données SQLite. Le **jeton cloud actograph.io** sert aux transferts de chroniques. La [version web](#version-web) dispose de sa propre session. L'activation étudiant/pro est encore un autre mécanisme, décrit dans [comptes et licences](comptes-et-licences.md).

## Session locale de l'application

En Electron, l'API crée/sélectionne le compte local `_pc-{osUser}` et le frontend le connecte automatiquement avec le mot de passe dérivé par `deriveElectronLocalPassword`. L'utilisateur n'a pas de formulaire de connexion locale à remplir. `front/src/pages/gateway/Loading.vue` attend le backend, appelle le login puis détermine l'accès étudiant/pro.

En production, Electron démarre le sous-processus, attend son IPC `backend-ready` et vérifie sa santé HTTP. L'API écoute sur la boucle locale et vérifie aussi le secret `ACTOGRAPH_DESKTOP_TOKEN` fourni par Electron. Ce secret protège la session du processus et ne remplace pas les contrôles JWT des routes métier. Voir [architecture](architecture.md).

### Contrat JWT

| Requête au bureau | Corps | Réponse |
|---|---|---|
| `POST /auth-jwt/login` | `{ username, password }` | `{ token }` |
| `POST /auth-jwt/refreshToken` | `{ token }` | `{ token }` |

Les appels métier portent `Authorization: Bearer <token>`. L'API signe les JWT avec `JWT_SECRET` et une durée d'une heure (`3600s`). Le module `auth-jwt` se trouve dans `api/src/general/auth-jwt/`. Les contrôleurs métier vérifient les rôles et l'accès aux données de l'utilisateur.

### Stockage et renouvellement

`front/lib-improba/composables/use-auth/index.ts` stocke le JWT dans **`localStorage`, clé `token`**, puis configure Axios. Malgré les noms historiques `setCookiesWithToken` et `getTokenFromCookiesAndSaveIntoAxios`, le stockage principal n'est plus un cookie.

`attemptLogin` conserve un repli de compatibilité vers l'ancien cookie nommé `APP_NAME`, puis écrit le token renouvelé dans localStorage. La déconnexion retire la clé `token`, supprime l'ancien cookie et arrête le timer de refresh.

Le refresh intervient au rétablissement de la session, dans le parcours des intercepteurs et via un timer proactif de **25 minutes**. Un échec de refresh silencieux ne déconnecte pas immédiatement sur une erreur transitoire. L'intercepteur traite les erreurs d'authentification des requêtes : celles qui sont refusées en même temps, par exemple au réveil de l'ordinateur, attendent un seul renouvellement, puis repartent. Si la session ne peut pas être renouvelée, l'application revient à sa page de démarrage, qui reconnecte l'utilisateur local. Les mots de passe locaux sont hashés avec `bcryptjs`, 10 rounds.

<a id="version-web-étudiante"></a>

## Version web

**Disponible en développement local, sans publication du service.** La [SPA](web.md) protège les écrans de travail et les panneaux détachés. La configuration locale utilise un [site simulé](../e2e/web/mock-site.mjs). Y saisir uniquement les identifiants fictifs prévus. La connexion au site réel reste à valider avant ouverture.

### Du compte du site à la session de travail

Les chemins du tableau sont relatifs à l’API indiquée. `SITE_API_URL` est l’adresse du site vue par le navigateur, `ACTOGRAPH_SITE_API_URL` celle que joint le serveur métier. Les deux doivent désigner le même service de comptes. `API_URL` désigne l’API de l’application.

| Étape | Destinataire et route | Contrat |
|---|---|---|
| 1. Connexion | Site, `POST /auth/login` | Le navigateur transmet `{ username, password }` au site, qui répond avec `{ token }`. |
| 2. Échange | Application, `POST /security/web/session` | Le navigateur transmet le jeton du site dans `{ siteToken }`. L’application répond avec son propre `{ token }` après vérification. |
| 3. Vérification pendant l’échange | Site, `GET /users/current` | Le serveur métier utilise `Authorization: Bearer <siteToken>`. Il exige une réponse HTTP 200 avec un identifiant entier positif. En cas de refus, de réponse invalide ou de délai dépassé, il renvoie HTTP 401 au navigateur. |
| 4. Licence pendant l’échange | Site, `GET /licenses/web-access` | Le même jeton donne `{ userId, professionalUntil }`. Le serveur vérifie la concordance de l’identité et borne l’échéance en millisecondes Unix à 24 heures. Une valeur nulle indique un compte étudiant. Une erreur laisse l’accès étudiant avec un avertissement. |
| 5. Profil | Application, `GET /users/current` | Le navigateur présente le JWT de l’application. Le profil porte le rôle `user`, indépendamment des rôles et licences sur le site. `webProfessionalMs` donne la durée professionnelle restante, zéro en étudiant ou `null` en cas de vérification indisponible. |
| 6. Renouvellement | Application, `POST /auth-jwt/refreshToken` | Un JWT valide dans `{ token }` permet de recevoir un nouveau `{ token }` pour la même session sans prolonger l’échéance de licence signée. |

Le [service de comptes web](../api/src/core/security/services/web-account.service.ts) associe l’identifiant stable du site à un profil web unique. Il met à jour le prénom, le nom et la date de dernière connexion. Il ne rapproche jamais les comptes par leur nom. L’application ne conserve ni l’adresse électronique du site, ni son mot de passe, ni son jeton.

En mode web, NestJS n’enregistre aucune route de connexion locale, d’inscription, de récupération de mot de passe, d’administration ou d’activation Electron. Seul le renouvellement reste disponible sous `/auth-jwt/`. Avec le service de comptes réel, les liens d’inscription et de récupération ouvrent le site. Le [client de connexion](../front/src/services/users/auth.service.ts) utilise des requêtes séparées pour le site et l’application.

### Durée et révocation

Le [JWT web](../api/src/core/security/services/web-session.service.ts) vaut **une heure au maximum**. L’échéance absolue de la session est fixée à **24 heures après la connexion**. Le renouvellement exige un jeton encore valide et ne décale jamais cette échéance. Chaque requête protégée vérifie dans PostgreSQL la session, son expiration et le profil actif. L’effacement du profil revalide la session après acquisition du verrou sur l’identité. Une nouvelle connexion avec le même compte invalide la précédente dès sa prochaine requête. Le site est consulté lors de l’échange initial. Une suspension ultérieure sur le site ne révoque donc pas immédiatement une session de l’application.

Le [client web](../front/lib-improba/composables/use-auth/web.ts) partage le JWT dans `localStorage.token` et un marqueur de session distinct dans `actograph_session`. Il renouvelle le JWT au rechargement et toutes les 25 minutes. Un onglet qui reprend après un changement de session recharge son document. Le client écarte les réponses tardives de l’ancienne session.

« Se déconnecter » retire les clés locales, efface l’en-tête d’autorisation, masque les écrans et demande la révocation par `DELETE /security/web/session`. Les autres onglets réagissent au changement de stockage ou à leur réveil. Hors connexion, la fermeture locale reste possible. Si la demande de révocation échoue, le serveur conserve la session jusqu’à son expiration ou à la prochaine connexion.

### Suppression du profil web

`DELETE /users/current` exige le JWT de l’application. Après suppression, la réponse HTTP 204 confirme que la transaction a abouti. La [purge périodique](../api/src/core/cron-tasks/web-retention.task.ts) utilise la même suppression pour les profils inactifs uniquement si `WEB_INACTIVE_ACCOUNT_RETENTION_DAYS` contient un entier positif. Elle se fonde sur la dernière connexion au site via l’application, sans compter les renouvellements du JWT. La purge travaille par transactions de 50 comptes au maximum. Chaque lot validé reste supprimé si le suivant échoue. La prochaine exécution reprend les comptes encore éligibles. Le compte du site reste intact. Voir [comptes et licences](comptes-et-licences.md) pour le parcours utilisateur et les [tests d’intégration](../api/src/core/security/web-session.spec.ts) pour la révocation et les données dépendantes.

## Cloud actograph.io

Le compte cloud est hébergé sur l'API du site et partagé avec les usages cloud. La modale bureau `CloudLoginDialog` appelle `actographAuthService`, indépendamment du composable `use-auth` local.

### Connexion cloud

Le bureau envoie `{ login, password }` à `POST https://actograph.io/api/auth-tokens` et reçoit `{ value, createdAt, id }`.

`login` accepte l'email ou l'identifiant historique. `value` est un **token opaque du contrat cloud**, utilisé via `X-Auth-Token`, pas le JWT local ni le JWT de l'espace client web.

Le service conserve token, identifiant et mot de passe dans les clés `actograph_cloud_*` de localStorage pour renouveler la session. La déconnexion efface ces valeurs. En Electron de production, `desktopFetch` fait passer les requêtes cloud via le bridge du processus principal. En développement bureau, il peut utiliser `fetch`. L’application web n’initialise pas le cloud.

Le nuage connecté du tiroir ouvre `CloudDisconnectDialog` avec confirmation. « Changer de compte » dans `CloudSyncDialog` déconnecte puis propose une nouvelle connexion. Les transferts de chroniques passent par `use-cloud` et `actographCloudService`. La synchronisation des relevés vers SQLite ne fait pas de transfert cloud.

### Mot de passe oublié dans la modale cloud

| Étape | Endpoint site | Corps |
|---|---|---|
| Demande d'email | `POST https://actograph.io/api/auth/forgot-password` | `{ username }` |
| Nouveau mot de passe | `POST https://actograph.io/api/auth/reset-password` | `{ token, password }` |

L'email est envoyé à l'adresse du compte. L'utilisateur colle le lien ou le token dans la modale, définit son mot de passe puis revient à la connexion cloud. Le JWT web éventuellement renvoyé par la réinitialisation n'est pas enregistré comme session cloud. Utiliser ces endpoints, plutôt que les routes `auth-jwt` de l'API locale.

### Accès pro et compte cloud

La clé pro et le compte cloud sont deux objets distincts. Les clés de versions antérieures peuvent être saisies dans la page d'activation. Les comptes anciens restent accessibles par email ou identifiant historique. L'accès étudiant ne demande pas de clé. Voir [validation des licences](license-validation.md) pour les contrôles et les conditions du repli hors ligne.

## Dépannage et sources

- Si le bureau ne démarre pas, vérifier le superviseur, les journaux et la connexion locale avant les identifiants.
- Si le JWT local expire, contrôler la configuration de `JWT_SECRET`, le renouvellement, la présence de la clé `token` et la réponse de l’API locale.
- Si le cloud est refusé, contrôler l’identifiant et les réponses du site. La connexion locale ne prouve pas la connexion cloud.
- Un mot de passe cloud oublié se traite dans `CloudLoginDialog`.
- En web, distinguer un refus du site à la connexion, un échec de vérification pendant l’échange et une session de travail expirée ou remplacée. Vérifier les codes HTTP sans copier les mots de passe, les jetons ou les en-têtes dans les journaux ou les tickets.

Pour le bureau, consulter `front/src/pages/gateway/Loading.vue`, `front/lib-improba/composables/use-auth/`, `front/src/services/users/auth.service.ts`, `front/src/services/cloud/actograph-auth.service.ts`, `front/src/services/cloud/actograph-cloud.service.ts`, `front/src/utils/desktop-fetch.ts` et `api/src/general/auth-jwt/`.
