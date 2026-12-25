# Serveur MCP d'ActoGraph (bureau et web) : plan d'implémentation

Date : 24 décembre 2026. Branche : `feat/mcp`. Version 2 du plan, corrigée après trois relectures indépendantes (sécurité, architecture, usages). Les corrections issues des relectures sont marquées **[R]**.

## 1. But

Permettre à l'assistant IA d'un utilisateur (Claude, ChatGPT, Claude Code, Cursor…) de travailler sur ses chroniques ActoGraph par le protocole MCP : lire, créer une chronique avec son protocole et des dizaines de relevés d'un coup, corriger, calculer les statistiques, exporter, obtenir le graphe.

Usage directeur : un utilisateur arrive avec des relevés saisis en vrac. Son IA les remet en forme (dates, noms), puis crée en un appel une chronique conforme à un protocole, avec ses 60 relevés.

## 2. Règles qui ne se discutent pas

1. **Désactivé par défaut, par utilisateur**, sur le bureau comme sur le web. Sans activation : aucune écoute, aucun jeton accepté, aucune ligne écrite.
2. **Discret** : un seul point d'entrée, dans Préférences, sous une section repliée.
3. **Coupure immédiate** : désactiver révoque clés, autorisations, tickets et demandes en cours, et bloque aussi les écritures déjà lancées (section 9).
4. **Authentification obligatoire.** Bureau : clé générée par ActoGraph. Web : compte du site, par OAuth 2.1.
5. **Isolation stricte entre comptes.** L'identité vient du jeton seul. Tout accès passe par un chargeur unique qui filtre sur le propriétaire avec une condition SQL explicite.
6. **Confiance à l'IA** : un avertissement à l'activation, puis aucune confirmation, sauf trois actions critiques.
7. **Aucun changement pour qui n'active pas la fonction.** Le code MCP et le rendu sont chargés à la première utilisation. Le code existant touché est listé en section 13.
8. Bureau et web connectables en même temps, sans confusion possible (identifiants préfixés).

Hors périmètre : mobile, enregistrement en direct, vidéo, cloud, compte et licences.

## 3. Essais techniques (24/12/2026)

| Essai | Résultat | Conséquence |
|---|---|---|
| SDK MCP | SDK officiel v2 (`@modelcontextprotocol/server` 2.6.0, `@modelcontextprotocol/node` 2.1.3), stable, CommonJS. Sert 2025-11-25 et 2026-07-28 sur un point d'entrée sans état. Ne compile pas avec TypeScript 4.8.4 (typages de zod), compile avec 5.0.4. | TypeScript de l'API épinglé à 5.0.4, dans un commit à part, `ts-jest` aligné. Build et 252 tests verts à l'essai. |
| Carte de confirmation (élicitation) | Sans état, seulement sur 2026-07-28. | Carte si le client l'annonce, sinon confirmation en deux temps. |
| OAuth | Aucune bibliothèque adaptée. Serveur écrit à la main, prouvé par 24 tests et par les clients officiels v1 et v2. | Applications connues inscrites dans le code, lecture durcie du document des autres (section 8), jetons opaques hachés. |
| Graphe sans navigateur | Le vrai moteur produit SVG et PNG sous Node sans module natif (opentype.js, police Arimo, `@resvg/resvg-wasm`). Écart inférieur à 1 px avec Chrome. | Build CommonJS de `packages/graph`, entrée sans navigateur, rendu dans un fil d'exécution séparé. |

## 4. Architecture

Une couche d'outils dans l'API, deux portes.

```
IA ── pont stdio + clé ──▶ écoute 127.0.0.1, port aléatoire (bureau) ─┐
IA ── HTTPS + OAuth ────▶ route /mcp de l'API (web) ──────────────────┤
                                                                       ▼
                         contexte { userId, porte, client } ──▶ outils MCP
                                                                       │
                    chargeur « chronique possédée » + écrivain ◀───────┘
                    (une transaction, règles de @actograph/core)
```

Dossier `api/src/mcp/` :

| Dossier | Rôle |
|---|---|
| `mcp.module.ts` | Module Nest importé par `CoreModule`. |
| `contracts/` | Types figés au lot 0 : contexte, définition d'outil, format d'erreur, identifiants, photographie, API de réglages. |
| `db/` | Entités, et `McpDb` : seul passage vers la base. |
| `settings/` | Activation par utilisateur, droit d'accès, routes de l'interface (`/mcp-admin/*`). |
| `desktop/` | Clé, écoute locale, fichier d'accès, pont stdio. |
| `oauth/` | Serveur d'autorisation (web). |
| `server/` | Intégration du SDK, garde d'authentification, route `/mcp`, registre automatique des outils. |
| `domain/` | Chargeur possédé, écrivain, interventions, confirmations, limites, rendu, guide. |
| `tools/` | Un fichier par outil. |

Règles de structure :

- **[R] Chargeur possédé.** `userId` est un type validé (entier strictement positif) ; la requête porte `WHERE o.id = :id AND o."userId" = :userId` en clair. TypeORM ignore un filtre dont la valeur est `undefined` : ce chargeur ne s'appuie donc jamais sur un `where` objet. Un outil ne reçoit ni dépôt ni entité ni `protocolId`. Un test d'architecture le vérifie.
- **[R] `McpDb`.** Toute lecture-écriture MCP sur SQLite passe par la file d'écriture existante (`withObservationWriteTransaction`), y compris `lastUsedAt` et les révocations. Une écriture hors file peut être perdue quand une autre transaction est annulée.
- **[R] Chargement paresseux.** Le SDK et le rendu sont des paquets séparés, chargés à la première utilisation. Le démarrage de l'API ne dépend d'aucun d'eux.

## 5. Données

Nouvelles tables seulement. Toutes existent dans les deux bases (SQLite et PostgreSQL) et sont déclarées comme entités, pour garder un seul chemin de code et satisfaire le contrôle de schéma ; celles d'une seule porte restent vides sur l'autre.

| Table | Contenu |
|---|---|
| `mcp_settings` | `userId` (clé), `enabled`, `epoch`, `enabledAt`, `warningAcceptedAt`, `verifiedAt`, `verifiedProfessional` |
| `mcp_desktop_keys` | `id`, `userId`, `hash`, `epoch`, `createdAt`, `lastUsedAt` |
| `mcp_interventions` | `id`, `userId`, `observationId` (entier simple), `door`, `clientName`, `tool`, `kind`, `summary`, `requestId`, `snapshot`, `contentHashBefore`, `contentHashAfter`, `status`, `pinned`, `createdAt`, `undoneAt` |
| `mcp_confirmations` | `hash`, `userId`, `epoch`, `clientId`, `tool`, `targetsHash`, `expiresAt`, `usedAt` |
| `mcp_files` | `id`, `userId`, `name`, `mime`, `bytes`, `expiresAt` (web : fichiers à télécharger) |
| `oauth_grants`, `oauth_tokens`, `oauth_used_requests` | selon l'essai OAuth, avec `epoch` |

- **[R]** `userId` : clé étrangère `ON DELETE CASCADE`. `observationId` : pas de clé étrangère, pour ne jamais bloquer une suppression. Test : effacement de compte et purge d'inactivité avec des lignes MCP et OAuth.
- **[R] `epoch`** : compteur incrémenté à chaque activation et désactivation. Toute preuve d'accès porte l'epoch de sa création ; une preuve d'un epoch passé est refusée. Réactiver ne ranime rien.
- Absence de ligne dans `mcp_settings` = désactivé.
- **[R]** Retour à une version antérieure de l'application : les tables en plus ne gênent pas (vérifié sur SQLite à la relecture, gardé en test).

## 6. Activation et réglages

Routes `/mcp-admin/*` de l'API principale, protégées par la session habituelle (`JwtAuthGuard`) :

- `GET settings` ; `POST enable` (avec `acceptedWarning`) ; `POST disable` ; `POST desktop-key` (nouvelle clé).
- `GET activity?since=` : chroniques modifiées par l'IA.
- `GET interventions`, `POST interventions/:id/undo` : l'utilisateur annule lui-même.
- Web : `GET connections`, `DELETE connections/:id` ; `GET files/:id` (téléchargement).

**Décision du 25/12/2026.** Sur le web, un fichier se télécharge par un lien direct, sans connexion et sans passer par l'interface : `GET /mcp-files/<secret>/<nom>`. Le secret est tiré au hasard, seule son empreinte est en base (`mcp_files.id`), et `mcp_files.grantId` lie le lien à la connexion qui l'a produit : la couper, ou éteindre la fonction, coupe le lien. Il dure une heure. La route `GET mcp-admin/files/:id` et la page `/#/ai-file/<id>` disparaissent. Risque accepté : toute personne qui a le lien peut télécharger le fichier pendant cette heure.

**Droit d'accès** : une fonction `McpEntitlement.check(userId)` et un réglage `MCP_ENTITLEMENT` : `professional` (défaut proposé) ou `all`. Bureau : licence professionnelle active ; le canal de test est exempté, pour pouvoir essayer. Web : statut professionnel constaté à une connexion récente. Passer à `all` ouvre aux étudiants sans autre changement.

**Décision du 25/12/2026.** Le MCP est ouvert aux étudiants, avec les limites de l'accès étudiant : tous les outils, mais la mention « Accès étudiant » sur les graphes produits et un avis avec les statistiques. Une licence professionnelle retire les deux. Sur le bureau, tout le monde y a droit et aucune variable d'environnement n'est lue ; l'exemption du canal de test disparaît. Sur le web, `all` devient le défaut et `MCP_ENTITLEMENT=professional` garde l'ancienne règle. Ce paragraphe remplace le précédent.

**[R] Web, fraîcheur du compte.** Le compte et la licence ne sont vérifiés auprès du site qu'à la connexion. Règles :

- activer la fonction et approuver une application exigent une connexion de moins de 15 minutes (sinon l'écran demande de se reconnecter) : un jeton de session volé ne suffit pas à ouvrir un accès durable ;
- l'accès MCP cesse 7 jours après la dernière connexion à ActoGraph web (`MCP_WEB_MAX_IDLE_DAYS`), et reprend à la connexion suivante ;
- une autorisation dure 30 jours au plus.

## 7. Porte bureau

**[R] Pas de port fixe.** Un port fixe est libre quand ActoGraph est fermé : un autre programme, ou un autre utilisateur du même poste, pourrait s'y installer et recevoir la clé. Conception retenue :

- L'API ouvre une écoute HTTP séparée sur `127.0.0.1`, **port aléatoire**, seulement si l'utilisateur local a activé la fonction. Elle ne sert que `POST /mcp`.
- Elle écrit un **fichier d'accès** (port, numéro de processus) dans le dossier de données de l'utilisateur, lisible par lui seul.
- Un **pont stdio** (un fichier JavaScript sans dépendance, livré avec l'application et en extension `.mcpb`) est lancé par le client d'IA. Il lit le fichier d'accès, exige du serveur une **preuve** (HMAC d'un défi, calculée avec l'empreinte de la clé) avant d'envoyer quoi que ce soit, puis relaie les messages avec la clé.
- Le pont est lancé avec l'exécutable d'ActoGraph en mode Node : aucun Node à installer.
- Clé : `agk_` + 32 octets aléatoires. Seule son empreinte est stockée. Comparaison à temps constant, délai fixe après un échec (pas de blocage global).
- Contrôles : `Host` local, `Origin` absent ou local, chemin, méthode, taille.
- Cycle de vie : l'écoute démarre après l'annonce « prêt » de l'API, sans jamais bloquer ni faire échouer le démarrage ; pas de démarrage automatique en mode développement ; à l'arrêt, elle se ferme en premier.
- L'utilisateur MCP est l'utilisateur local (`getLocalUsername()`), jamais un autre compte de la base.
- Les réglages affichent le bloc de configuration prêt à coller pour Claude Desktop, Claude Code, Cursor et VS Code.
- Un accès HTTP direct à port fixe (inférieur à 32768) pourra être ajouté plus tard en option explicite.

ActoGraph doit être ouvert pour que l'IA travaille ; sinon le pont répond par un message clair.

## 8. Porte web

Existe sur un serveur seulement si `MCP_PUBLIC_URL` est défini et valide (interrupteur général, transmis au conteneur). Ressource : `<MCP_PUBLIC_URL>/mcp`.

- Code d'autorisation, PKCE S256 obligatoire, clients publics.
- **Ouvert à toute application MCP conforme** (décision du 24/12/2026 : MCP est générique, pas de liste d'éditeurs). Trois façons d'être identifiée, toutes avec correspondance exacte de l'URI de retour (seul le port d'une adresse locale peut varier) :
  - **Applications reconnues** : Claude, ChatGPT, Claude Code, Codex, Cursor, VS Code, Mistral. Identifiant et adresses de retour inscrits dans le code, aucune récupération d'URL. L'écran d'accord affiche « reconnue par ActoGraph ».
  - **Document d'identité du client (CIMD)** pour les autres : l'identifiant est une URL HTTPS que le serveur lit. Lecture durcie : HTTPS seulement, adresse résolue une fois et connexion sur cette adresse (jamais d'adresse privée, locale ou de lien local), aucune redirection suivie, 5 Ko et 3 secondes au plus, mise en cache, débit par IP, `client_id` du document identique à l'URL.
  - **Inscription dynamique (DCR) sans stockage** pour les clients qui n'ont pas de document : l'identifiant rendu est un jeton scellé qui contient les adresses de retour et le nom déclarés. Rien n'est écrit en base, une rafale d'inscriptions ne coûte rien.
- **Écran d'accord pour une application non reconnue** : l'adresse de retour est l'information principale, en grand ; le nom déclaré est présenté comme une déclaration (« se présente comme … ») et ne peut pas reprendre le nom d'une application reconnue ; mention « application non reconnue par ActoGraph » ; pour une adresse de retour locale, « une application installée sur cet ordinateur ».
- **Risque résiduel assumé** : l'hameçonnage par un lien d'autorisation fabriqué (l'utilisateur approuve lui-même une application malveillante). Bornes : fonction éteinte par défaut et jamais activable depuis l'écran d'accord, connexion au site de moins de 15 minutes, demande valable 5 minutes, applications connectées listées et révocables dans les préférences, rappel à la connexion suivante pour chaque nouvelle application. Réglage d'hébergement `MCP_WEB_CLIENTS` = `open` (défaut) ou `known` pour revenir aux seules applications reconnues en cas d'abus.
- **[R] Demande d'autorisation sans écriture** : `GET /oauth/authorize` valide la demande et la scelle dans un jeton signé de 5 minutes. Rien n'est écrit en base avant authentification.
- Consentement dans l'application (`/#/connect`) : application, adresse de retour, compte. Jamais d'approbation automatique. La page prévient qu'une connexion depuis un autre appareil ferme la session en cours ailleurs. La destination survit au détour par la connexion.
- Approbation : `POST /oauth/requests/approve` avec la session de l'application (en-tête, pas de cookie), session de moins de 15 minutes, demande à usage unique.
- Jetons opaques préfixés, hachés. Accès 1 h. Renouvellement tournant ; **[R]** réutilisation tolérée 60 secondes (clients à plusieurs processus), au-delà toute la famille est révoquée.
- Liés à la ressource à chaque étape ; `iss` dans chaque réponse.
- **[R] Authentification en garde Nest**, liste des routes publiques figée par un test. Le corps de `/mcp` n'est lu qu'après un premier contrôle du jeton, limité à 8 Mo.
- À chaque appel : jeton, epoch, compte actif, fonction activée, droit d'accès, fraîcheur du compte. Aucun cache.
- Débits : par compte sur `/mcp`, par IP sur les routes OAuth.
- Les jetons MCP ne touchent pas `web_sessions`.
- **[R] Hébergement** : `MCP_PUBLIC_URL` dans `docker-compose.yml`, `validateWebConfig` et le guide ; deux règles de proxy `/.well-known/…` ; tables OAuth exclues des sauvegardes et vidées à la restauration, comme `web_sessions`.

La porte web est codée après la porte bureau, puis relue en sécurité avant toute ouverture. Les vrais clients hébergés ne peuvent être essayés qu'avec une adresse publique.

## 9. Garde-fous

**Écriture.** **[R]** Chaque outil d'écriture s'exécute en **une seule transaction**, sous les verrous existants :

1. relire le réglage (`enabled`, `epoch`) dans la transaction : une désactivation bloque aussi un appel en cours ;
2. charger la chronique possédée ;
3. calculer l'état cible en mémoire avec les règles de `@actograph/core` ;
4. valider le résultat entier ;
5. enregistrer la photographie de l'état précédent (intervention) ;
6. écrire les différences.

Une erreur annule tout. Les méthodes de services qui acceptent déjà un `manager` sont réutilisées ; aucune méthode qui prend elle-même le verrou n'est appelée dans la transaction (blocage constaté à la relecture).

**[R] Règles que les services ne portent pas** et que l'écrivain applique lui-même, par des fonctions pures testées : renommer un observable renomme ses relevés ; couleurs par défaut de la palette ; ordre des éléments ; fuseau horaire enregistré ; bornes de séance ; copie des relevés d'origine avant la première modification d'une chronique enregistrée ; jamais d'écriture de `videoPath`.

**Retour arrière.**

- **[R]** Annuler restaure la photographie **sur place, par identifiant** : les relevés gardent leurs identifiants, ceux que l'utilisateur avait supprimés avant restent supprimés.
- **[R]** Ordre strict : on annule la dernière intervention d'une chronique. Annuler jusqu'à une intervention plus ancienne exige `includeLater` et liste tout ce qui sera défait.
- Annuler une création met la chronique créée à la corbeille.
- Supprimer met à la corbeille ; la restauration se fait par la photographie. **[R]** L'IA ne voit dans la corbeille que ce qu'elle y a mis.
- **[R]** « Modifiée à la main depuis » se juge sur une empreinte du contenu (relevés, protocole, annotations) qui ignore les réglages d'affichage.
- **[R]** Rétention : 30 jours ; 30 photographies par chronique, plus la première de chaque journée, protégée : une rafale de petites écritures ne chasse pas l'état d'origine.

**[R] Plafonds contre un emballement** : 5 000 relevés par appel, 100 000 par chronique, nombre d'écritures par heure et de créations par jour par compte, taille des photographies par compte. Dépassement : refus expliqué.

**Enregistrement en cours.** **[R]** Écriture refusée seulement si la chronique est enregistrée en direct, sans relevé de fin, et active depuis moins de 15 minutes. Une chronique laissée ouverte peut être close par l'IA.

**Trois actions critiques, avec confirmation** (liste validée) :

1. supprimer une ou plusieurs chroniques ;
2. vider une chronique. **[R]** Jugé sur l'effet, pas sur la forme : l'appel laisserait moins de la moitié des relevés (ou aucune catégorie) par rapport à l'état d'avant les interventions de l'IA des 30 dernières minutes. Supprimer en plusieurs fois ne contourne pas la règle ;
3. annuler alors que la chronique a été modifiée à la main depuis.

Carte native si le client annonce l'élicitation. Sinon l'outil répond « confirmation requise » avec une phrase prête à montrer à l'utilisateur (noms nettoyés) et un ticket. **[R]** Ticket aléatoire, haché en base, à usage unique, valable 10 minutes, lié à l'utilisateur, à l'epoch, au client, à l'outil et aux cibles exactes. Après une action confirmée par ticket, ActoGraph affiche un avis visible avec « Annuler ». Limite connue : le ticket protège d'une erreur, pas d'une IA qui confirmerait seule ; rien de ce qui se confirme n'est irréversible.

**Jamais par MCP** : vider la corbeille, supprimer le compte, activer ou désactiver la fonction, gérer clés et autorisations.

**[R] Texte hostile.** Noms, descriptions et notes sont rendus comme données, dans des champs délimités ; le guide le dit à l'IA. Les erreurs renvoyées ne contiennent ni pile ni SQL ; un test parcourt les journaux à la recherche de clés ou de jetons.

## 10. Outils

Quinze outils. Noms et descriptions en anglais, vocabulaire français d'ActoGraph entre parenthèses. Annotations toutes explicites (`readOnlyHint`, `destructiveHint`, `idempotentHint`, `openWorldHint`).

**[R] Identifiants préfixés** : `desk-12` sur le bureau, `web-12` sur le web. Un identifiant de l'autre porte est refusé avec un message qui le dit.

| Outil | Rôle |
|---|---|
| `actograph_guide` | Vocabulaire, règles, heures et fuseaux, recettes, limites. |
| `list_chronicles` | Nom, type, nombre de relevés, période observée ; recherche, filtre par dates, pagination. |
| `get_chronicle` | Métadonnées, fuseau, protocole avec identifiants, annotations, résumé des relevés, empreinte, heure du serveur. |
| `get_readings` | Relevés paginés, filtres ; JSON ou CSV compact. |
| `get_statistics` | Générales, par catégorie, conditionnelles ; **[R]** sur une ou plusieurs chroniques (20 au plus), en table compacte. |
| `render_graph` | PNG et SVG ; période et dimensions au choix. |
| `export_chronicle` | `.jchronic`, relevés, protocole et statistiques en table. |
| `history` | Interventions de l'IA, corbeille de l'IA. |
| `create_chronicle` | Chronique complète en un appel : type, fuseau, protocole, relevés ; ou copie du protocole d'une autre chronique. |
| `add_readings` | Ajout en lot validé contre le protocole. |
| `edit_readings` | Modifier, décaler, renommer, supprimer, dédoublonner, par identifiants ou par sélection (période, catégorie, observable). |
| `edit_protocol` | Ajouter, renommer, déplacer, supprimer catégories et observables ; réglages graphiques. |
| `edit_chronicle` | Nom, description, fuseau, annotations, clôture d'un enregistrement laissé ouvert. |
| `delete_chronicles` | Corbeille, après confirmation. |
| `undo` | Annuler la dernière intervention, ou restaurer une chronique supprimée par l'IA. |

**Décision du 25/12/2026.** Le protocole n'est plus créé d'office par l'IA : il se construit avec l'utilisateur, à partir de ce qu'il veut observer et de ses hypothèses. S'il ne sait pas, l'IA suggère comme un ergonome senior et il choisit ; un protocole donné est créé tel quel. Tout appel qui crée des catégories (`create_chronicle`, `add_readings`, `edit_protocol`) doit porter `protocolBasis`, sinon il est refusé. La déclaration est gardée avec l'intervention, sans migration, et montrée à l'utilisateur. Limite acceptée : le serveur ne peut pas vérifier qu'elle est vraie. Détails : [assistants IA](../features/mcp.md#le-protocole-se-construit-avec-lutilisateur).

La fusion de chroniques est laissée de côté : la relecture a constaté que le service de fusion existant ne garde, pour l'analyse, que la première des deux séances. À corriger d'abord, hors de ce chantier.

Règles de conception **[R]** :

- **Heures.** L'IA envoie des heures locales et un fuseau IANA (`timeZone`), ou des instants ISO avec décalage. Le serveur convertit avec `@actograph/core` (heure d'été comprise), refuse une heure ambiguë en disant laquelle, enregistre le fuseau. Mode chronomètre : durées écoulées.
- **Bornes.** Un relevé hors de la séance (avant le début, après la fin) est stocké mais ignoré par le graphe et les statistiques. Le serveur gère donc les bornes : `session` à la création, `outOfBounds: extend | error` à l'ajout, et `excludedFromAnalysis` dans chaque réponse.
- **Noms.** Comparaison sans casse, accents ni espaces superflus ; propositions de noms proches ; catégorie obligatoire pour un nouvel observable ; nature de catégorie obligatoire (`state` ou `event`).
- **Création.** Tout est validé en mémoire avant la première écriture, puis écrit en une transaction, y compris sur le bureau. `requestId` rend un nouvel essai sans effet.
- **Statistiques conditionnelles.** Noms vérifiés contre le protocole, conditions incohérentes refusées avec explication.
- **Erreurs.** Écrites pour l'IA : indice de la ligne dans son propre envoi, cause, correction attendue.
- **Tailles.** Réponses sous 25 000 jetons. Ce qui dépasse devient un fichier.
- **Fichiers.** Bureau : enregistrés dans le dossier d'export d'ActoGraph, chemin renvoyé. Web : lien vers l'application, téléchargement après contrôle de la session, valable 1 heure.

## 11. Rendu du graphe

- `packages/graph` : second build CommonJS vers un dossier ignoré par git (`dist-cjs`), entrée `headless` exportée par sous-chemin seulement (jamais par l'index, que le front et le mobile compilent), trois retouches du moteur sans effet dans le navigateur, option de construction pour injecter l'application. Aucune dépendance npm ajoutée à `packages/graph` : opentype.js et resvg restent dans `api` et sont injectés.
- La légende et la mise en données passent de `front/` à `packages/graph`, dans un lot à part, avec comparaison des paquets du front avant et après.
- **[R]** Rendu dans un fil d'exécution séparé, avec plafond de mémoire et de durée, un rendu à la fois, débit par compte. Web : 5 000 relevés et 1 600 px au plus.
- Polices dans `packages/graph/assets` (déployées avec le reste). Chaînes de build : copie des fichiers à côté du paquet bureau ; `Dockerfile.api` construit `packages/graph` et place `core` à côté.
- Écarts connus : caractères absents d'Arimo vides dans le PNG ; hachures un peu plus sombres.

## 12. Interface

- Préférences, section repliée « Assistants IA (MCP) » : interrupteur, avertissement unique, clé affichée une fois, blocs de configuration, nouvelle clé, interventions avec « Annuler ». Web : applications connectées.
- Web : page de consentement, page de téléchargement.
- **[R] Chronique ouverte modifiée par l'IA** : pas de rechargement automatique (aucun signal fiable de « saisie en attente », et recharger lâche le verrou d'onglet). L'application affiche un avis bloquant « Votre IA a modifié cette chronique » avec « Recharger » ; tant qu'il est affiché, la saisie locale est suspendue. L'état est interrogé toutes les 5 secondes, seulement quand la fonction est activée.
- Français et anglais.
- Coordination avec le chantier « historique des versions », qui touche aussi `PreferencesDialog.vue`, le tiroir, les index i18n et `docs/product.md`.

## 13. Code existant touché

| Fichier | Changement |
|---|---|
| `api/package.json`, verrou | TypeScript 5.0.4 (commit à part), SDK, rendu |
| `api/esbuild.config.js` | Paquets séparés : SDK, rendu, fil de rendu, pont |
| `api/src/core/core.module.ts`, `observations/index.module.ts` | Import du module ; export de deux services |
| Registres de migrations et d'entités | Nouvelles tables |
| `ObservationService.create` | Option facultative de création en une transaction sur le bureau ; défaut inchangé |
| `api/src/web-http.ts` | Corps de formulaire sur `/oauth/token` et `/oauth/revoke` seulement ; contrôle d'origine adapté sur ces routes ; contrôle du jeton avant lecture du corps de `/mcp` |
| `front/src-electron/electron-main.ts` | Dossier d'export transmis à l'API ; pont dans les ressources |
| `front` : Préférences, routeur, destination après connexion web, composable d'observation | Section repliée, pages, avis de modification |
| `packages/graph` | Build CommonJS, entrée headless, légende partagée |
| `docker/web/*`, scripts de sauvegarde | Variable, `packages/graph`, tables OAuth |
| `.github/workflows/desktop-test-ci.yml` | Déclencher aussi sur `api/**` et `packages/**` |
| `docs/` | `product.md`, `docs/features/mcp.md`, `authentification.md`, `architecture.md`, `web.md` |

Aucune route existante ne change de contrat. Aucun service existant ne change de comportement par défaut.

Constat hors chantier, à traiter à part : certains chercheurs existants omettent le filtre propriétaire quand l'identifiant d'utilisateur est absent. Sans effet connu aujourd'hui (l'identifiant vient toujours de la session), mais des tests à deux comptes sur les routes existantes sont ajoutés.

## 14. Tests

- **Isolation** : chaque outil, appelé avec le jeton de A et les identifiants de B (chronique, relevé, élément de protocole, intervention, ticket, fichier) ; identifiant d'utilisateur `undefined` ou `null` refusé par le chargeur. Le test énumère le registre.
- **Fonction désactivée** : mêmes routes qu'avant, aucune écoute, aucune ligne MCP, SDK et rendu non chargés.
- **Coupure** : clé, jetons, renouvellement, ticket, demande en cours et écriture en vol refusés après désactivation ; rien ne revit à la réactivation.
- **Porte bureau** : mauvaise clé, `Host` ou `Origin` étranger, faux serveur sans preuve (le pont n'envoie pas la clé), port pris, redémarrage par le superviseur, arrêt pendant un appel.
- **OAuth** : les 24 tests de l'essai sur PostgreSQL et SQLite, échanges et renouvellements concurrents, tolérance de 60 secondes, session trop ancienne, liste des routes publiques.
- **Écritures** : 60 puis 5 000 relevés ; lot invalide sans aucune trace ; écriture de l'interface en parallèle ; processus tué en cours ; nouvel essai avec le même `requestId` ; relevés hors bornes ; fuseaux et changement d'heure ; renommage répercuté ; relevés d'origine conservés.
- **Retour arrière** : annulation, annulation après modification manuelle, après simple changement d'affichage, relevés supprimés avant qui restent supprimés, annotations, corbeille, rétention protégée.
- **Confirmations** : ticket expiré, rejoué, d'un autre compte, d'une autre cible ; vidage par petites suppressions.
- **Rendu** : essai sous Node 20 hors jest, dans le paquet bureau réel et dans l'image finale ; plafond de mémoire.
- **Non-régression** : suites de l'API, de `core`, de `graph`, du front ; lint et typage ; cycle de vie du bureau sur le paquet réel ; ouverture du nouveau schéma par l'ancienne liste de migrations ; effacement de compte, purge, sauvegarde puis restauration.
- **De bout en bout** : clients officiels du SDK v1 et v2 sur les deux portes ; Claude Code par le pont.

Non couvert ici : Claude, ChatGPT et Mistral réels sur le web (adresse publique requise) ; application empaquetée sous Windows et macOS.

## 15. Étapes

L'ordre change, pas le périmètre. Chaque étape laisse la branche dans un état cohérent.

| Étape | Contenu |
|---|---|
| A0 | TypeScript 5.0.4 (commit à part). Contrats figés : contexte, définition d'outil et registre automatique, erreurs, identifiants, chargeur et `McpDb`, entités et migrations finales, empreinte de contenu, format de photographie, API de réglages. Un outil `list_chronicles` qui marche de bout en bout par le SDK. |
| A1 | Porte bureau : écoute, clé, fichier d'accès, pont, réglages. |
| A2 | Lecture : guide, `get_chronicle`, `get_readings`, `get_statistics`, `export_chronicle`. |
| A3 | Écrivain, interventions, confirmations, plafonds ; `create_chronicle`, `add_readings`, `delete_chronicles`, `history`, `undo`. |
| A4 | Interface : Préférences, avis de modification, interventions. |
| B | Rendu : `packages/graph` headless, fil de rendu, `render_graph`, fichiers. |
| C | `edit_readings`, `edit_protocol`, `edit_chronicle`. |
| D | Porte web : OAuth, consentement, connexions, hébergement. |
| E | Revues indépendantes (sécurité, isolation, non-régression), corrections, documentation. |

A1, A2 et A3 se font en parallèle après A0, sur des dossiers disjoints. Seul le pilote touche aux manifestes, verrous, registres générés, modules partagés, CI et Docker.

## 16. Hors de ce plan

- Fusion dans `main`, version de test, mise en ligne : sur demande seulement.
- Essais avec les vrais clients hébergés.
- Fusion de chroniques, conversion de type, interrupteur « ne pas partager avec l'IA » par chronique, accès HTTP direct sur le bureau : plus tard, selon décision.
