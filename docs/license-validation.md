# Validation des clés sur le bureau

Le site émet les clés et conserve les informations de licence. Le bureau vérifie une clé, mémorise le choix d’accès et maintient une copie locale de la licence. Pour savoir qui peut obtenir la clé, voir [comptes et licences](comptes-et-licences.md). Pour les durées commerciales, voir la [référence produit](product.md).

Ce parcours concerne le **bureau Electron standard**. Le choix étudiant fonctionne sans clé. La variante de recette [ActoGraph Test](plans/20261217-recette-bureau.md) utilise un profil isolé et refuse l’activation professionnelle.

La [version web](web.md) fonctionne en développement local avec un site simulé. Elle n’est pas publiée. Le [compte du site](authentification.md#version-web) identifie l’utilisateur. Le site indique si ce compte dispose d’un [accès professionnel valide](comptes-et-licences.md#quel-accès-dans-le-navigateur-). L’API web n’expose ni `/security/electron/*` ni `/security/enabled-license`. La déconnexion et la suppression du profil web ne modifient aucune clé.

## Diagnostic rapide

| Situation | Vérification utile |
|---|---|
| Première activation sur un poste | Le serveur de licences doit être joignable. Saisir les sept groupes de quatre caractères dans « Je suis professionnel·le ». Attendre la fin du second chargement. |
| « Clé de licence invalide » | Vérifier la saisie et la licence du compte concerné. Le contrôle local et un refus explicite du serveur peuvent produire ce même message. |
| Serveur local indisponible | Vérifier le [démarrage d’Electron et de l’API locale](desktop.md). La requête de l’interface n’a pas reçu de réponse locale. |
| Serveur de licences indisponible | Vérifier la connexion et la disponibilité du service distant. Un poste déjà activé peut parfois continuer hors ligne. |
| Réponse incorrecte, notamment avec une ancienne clé | Contrôler le type et les champs renvoyés. Distinguer une incompatibilité du format, un refus de clé et une erreur d’adresse du service. |
| Clé acceptée puis retour au choix d’accès | Examiner les dates et le résultat du second contrôle. L’écriture du choix précède la vérification d’échéance. |

Pour le support, relever la version du bureau, le système, l’étape, le message exact et, si nécessaire, la référence interne de licence. Écarter des tickets publics les clés, mots de passe, jetons et copies du fichier d’accès.

## Première activation et démarrages suivants

1. **Saisie.** [ActivatePro.vue](../front/src/pages/gateway/ActivatePro.vue) appelle `POST /security/electron/activate-license`. L’API vérifie la longueur et la somme de contrôle, puis appelle le validateur de clé (PKV). Une compilation locale et un installateur officiel peuvent donner des résultats différents à cette étape.
2. **Contrôle sur le site.** Le [service de sécurité](../api/src/core/security/services/security/index.service.ts) appelle `POST {ACTOGRAPH_API}/license` avec un délai de dix secondes. Sur le site v3, la route historique est `POST /public/api/license`. Elle vérifie l’accès de l’application et recherche la clé. Cette demande est indépendante du compte cloud connecté.
3. **Enregistrement du choix.** Après validation de la [structure de la réponse](../api/src/core/security/services/license-response.ts), l’API [remplace le fichier d’accès](../api/src/core/security/services/access-file.ts) par renommage d’un fichier temporaire. Un échec avant remplacement conserve le choix encore présent. La confirmation de « Changer de licence » retire au préalable l’ancien fichier. L’activation seule ne met pas à jour la licence SQLite.
4. **Retour au chargement.** Comme à chaque démarrage, `POST /security/electron/determine-access` relit `access.json`. Un fichier absent, un JSON mal formé ou un choix non reconnu ramène à la sélection. Le choix `student` ouvre directement l’application. Le choix `license` entraîne une nouvelle vérification de la clé enregistrée.
5. **Actualisation et validité.** En ligne, le bureau interroge de nouveau le site, désactive les autres licences du compte local, enregistre celle reçue et vérifie ensuite `License.isValid()`. En cas de succès, l’interface récupère la licence via `GET /security/enabled-license`. Un échec à cette étape ne rétablit pas automatiquement l’ancien fichier ou l’ancienne licence active.

Lors d’une mise à jour, la [migration du profil](../api/config/path.ts) peut récupérer une fois un ancien `access.json` si le profil Electron de production n’en contient aucun. Un marqueur évite de rétablir cet ancien choix après un changement de licence.

Le choix étudiant passe par `POST /security/electron/activate-student` et n’enregistre que le type d’accès. `POST /security/electron/reset-access` retire le fichier de choix, sans révoquer une licence sur le site.

Voir le [contrôleur](../api/src/core/security/controllers/security.controller.ts), le [parcours Electron](../api/src/core/security/services/security/electron.ts), le [stockage local](../api/src/core/security/services/license/license.service.ts) et les [messages du formulaire](../front/src/utils/activation-error.ts).

## Dates, refus et fonctionnement hors ligne

Pour une licence limitée, le [contrôle de date](../api/src/core/security/entities/license.entity.ts) demande que le début soit atteint et que la fin soit strictement postérieure à l’instant du contrôle. Le mode `Duration` ajoute une durée en jours à la date de départ. Le mode `Date` utilise l’échéance fournie. Hors ligne, les dates sont relues de la base du poste, au jour près : le jour de fin compte en entier. Si `hasTimeLimit` est faux, ce contrôle accepte la licence sans examiner ses dates. Il ne consulte pas le contrat de maintenance.

Au démarrage, pour un accès professionnel déjà enregistré, le bureau teste l’hôte pendant cinq secondes au maximum. Toute réponse HTTP à cette première requête suffit à lancer la vérification distante. Le tableau décrit le [traitement des erreurs](../api/src/core/security/services/license-server-error.ts) de cette vérification.

| Résultat | Conséquence pour un choix professionnel enregistré |
|---|---|
| Hôte injoignable, délai dépassé, absence de réponse ou erreur HTTP 5xx | Recherche de la licence active de l’utilisateur local dans SQLite. Elle doit encore passer le contrôle de validité. |
| HTTP 401, ou HTTP 404 avec `License not found` | Refus de clé, sans recours à la licence locale. |
| Autre 404, par exemple `Wrong access` | Erreur d’accès au service, sans recours à la licence locale. |
| Réponse mal formée, type inconnu ou licence expirée | Retour au choix d’accès. Une ancienne copie ne remplace pas la réponse reçue. |

**Limites à prendre en compte.** Hors ligne, le bureau recherche la licence active par utilisateur local. Il ne compare pas sa clé à celle du fichier. Après un changement de clé, terminer le chargement en ligne avant de tester le mode hors ligne. La réponse historique du site ne transporte ni les affectations, ni les sièges, ni le champ administratif `isValid`. Ne pas garantir une révocation immédiate sur un poste à partir d’une modification dans l’espace client.

## Compatibilité des anciennes licences

Le bureau accepte `Support`, `Ultimate` et `Student` sans distinction de casse. Il convertit aussi `Ultimate Education` et `Ultimate Éducation` en `Ultimate`. La réponse doit notamment contenir un identifiant entier positif, le mode de date, une date de début exploitable, les booléens de limitation et de renouvellement, ainsi que l’échéance ou la durée requise. Le propriétaire peut manquer.

Deux cas demandent une attention particulière.

- Pour la maintenance, le site reconnaît d’autres libellés, dont `Advanced` et des variantes numérotées par poste. Si le serveur renvoie ces libellés tels quels, le bureau v3 examiné les refuse.
- Une ancienne clé de type `Student` passe par le parcours avec clé. [L’interface](../front/src/composables/use-license.ts) distingue les modes selon le choix enregistré. Elle peut donc afficher le mode professionnel pour cette clé, alors que le type reçu reste `Student`. Ce libellé ne modifie pas les droits de l’utilisateur.

## Où se trouvent les outils de gestion et de validation ?

L’inventaire du 17 décembre 2026 distingue trois responsabilités. La présence d’un fichier dans une copie locale ou dans Git ne suffit pas à identifier le code exécuté en production.

| Responsabilité | Emplacement et rôle |
|---|---|
| Gérer les clients, les ventes, les affectations et les sièges | Le dépôt distinct du site v3 contient les services de gestion et l’interface d’administration. Les données des clients doivent rester hors du dépôt public de l’application. |
| Émettre ou réafficher une clé | Le site appelle un générateur. L’inventaire retrouve le même binaire dans les dépôts des sites v1 et v3. Pour vérifier une clé déjà délivrée, le site recherche son empreinte en base sans relancer le générateur. |
| Contrôler une clé saisie sur le poste | Ce dépôt public contient le [validateur de développement](../api/src/core/security/services/key-testor.ts), le [script d’injection](../scripts/inject-key-validator.cjs) et la [publication bureau](../.github/workflows/publish.yml). Les implémentations PKV de production sont fournies séparément à la construction. |

**Module local hors Git.** L’inventaire a également repéré hors des dépôts un fichier de validation, des copies du générateur et des scripts d’analyse des licences et des demandes étudiantes. Aucun lien d’exécution entre ces scripts et l’émission des clés n’a été établi. L’équipe signale un outil local de gestion des licences et des clients hors Git et GitHub. Son périmètre exact reste à confirmer. Les fonctions d’administration du site décrites plus haut sont distinctes. Conserver les fichiers privés et les exports d’analyse hors des sources et des tickets publics.

## Construction officielle et tests

Dans le fichier suivi de l’application, `pkvGetKeyByte` renvoie `0` et `pkvCheckKey` renvoie `KeyStatus.GOOD`. Le parcours de publication du bureau remplace les deux corps de fonction avant compilation de l’API, dans la copie temporaire de l’environnement GitHub `deploy`. Les secrets `PKVGETKEYBYTE` et `PKVCHECKKEY` alimentent respectivement `PKV_GET_KEY_BYTE` et `PKV_CHECK_KEY`. Le script refuse une valeur vide ou une signature inattendue avant d’écrire. Ne jamais copier les corps privés dans les sources, tests ou journaux.

Une compilation locale sans injection conserve la somme de contrôle et l’appel distant. Elle ne valide pas le comportement du PKV officiel. Les tests suivants utilisent des exemples synthétiques ou des services simulés.

- `node --test scripts/inject-key-validator.test.cjs` à la racine pour le remplacement, les signatures et les valeurs manquantes.
- `yarn test --runInBand src/core/security` dans `api/` pour [l’activation](../api/src/core/security/services/security/activation.spec.ts), [le fichier d’accès](../api/src/core/security/services/access-file.spec.ts), [la réponse](../api/src/core/security/services/license-response.spec.ts) et [les erreurs du serveur](../api/src/core/security/services/license-server-error.spec.ts).

La [recette isolée du bureau](plans/20261217-recette-bureau.md) privilégie le parcours étudiant hors ligne. Une campagne professionnelle distincte avec un service de test devra vérifier la saisie initiale, le chargement suivant, la réouverture hors ligne et le changement de clé. Les tests simulés ne démontrent pas le fonctionnement d’un installateur publié avec une licence réelle.
