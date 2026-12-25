# Comptes, droits et licences

L’accès étudiant est gratuit, tout usage professionnel demande une licence par utilisateur. Cette page précise les cas, les offres, les comptes et l’activation. Pour découvrir le logiciel, voir la [page produit](product.md). Pour une clé refusée ou un démarrage hors ligne, voir le [diagnostic de l’activation](license-validation.md).

## Qui paie, qui ne paie pas ?

- **Étudiant inscrit, activité académique non commerciale.** Le [texte de licence, § 1](../LICENSE) prévoit un accès gratuit. Le site demande un établissement et une adresse électronique pour le parcours étudiant. Le [choix « Je suis étudiant·e »](../front/src/pages/gateway/ChooseVersion.vue) sur le bureau fonctionne sans connexion au site. Le compte créé par le formulaire donne accès à l’espace client commun. Il n’existe pas ici de rôle étudiant ni d’espace de travail séparé par école.
- **Établissement d’enseignement, public ou privé.** Une licence par utilisateur est nécessaire, y compris pour l’enseignement et la recherche non commerciaux ([§ 1 et § 2](../LICENSE)). L’offre Ultimate Éducation leur est destinée. Une école qui installe ActoGraph sur ses propres postes, par exemple en salle informatique, a besoin d’une licence par poste, même si seuls des étudiants s’en servent. Chaque étudiant inscrit garde son accès gratuit sur son propre poste.
- **Usage professionnel ou commercial.** Le [texte de licence, § 2](../LICENSE) demande une licence commerciale par utilisateur et interdit le partage. Pour une commande collective, vérifier les bénéficiaires et les conditions du devis. Un siège géré dans le site ne suffit pas à préciser ces conditions.
- **Essai professionnel ou gratuité générale.** Aucun troisième choix, compteur d’essai, code d’évaluation ou produit d’essai identifié dans le démarrage et le catalogue v3. La disponibilité du téléchargement et des sources ne confère pas d’autorisation d’essai. Pour une évaluation professionnelle, demander à l’éditeur les conditions applicables. La durée limitée d’une licence ne suffit pas à en faire une offre publique d’essai.

## Offres payantes

Le tableau reprend les prix HT et les durées de la [page des tarifs](https://actograph.io/fr/pricing), relus le 24 décembre 2026. Pour répondre à un client, se reporter au devis et aux dates de sa licence.

| Offre | Public et prix de référence | Usage et services annoncés | Demander un devis |
|---|---|---|---|
| Support | Professionnel, 200 € par utilisateur et par an | Licence limitée à 365 jours par défaut, renouvelable. Mises à jour, cloud, mobile et assistance pendant un an. | [Devis](https://actograph.io/fr/store/support?profile=pro) |
| Ultimate | Professionnel, 950 € par utilisateur | Usage permanent. Mises à jour, cloud, mobile et assistance annoncés pour quatre ans. | [Devis](https://actograph.io/fr/store/ultimate?profile=pro) |
| Ultimate Éducation | Écoles, universités et contexte éducatif, 650 € par utilisateur | Offre payante aux conditions Ultimate. Le site émet le type `Ultimate`. | [Devis](https://actograph.io/fr/store/ultimate-education?profile=pro) |
| Ultimate Entreprise | Organisation, sur devis selon le nombre de sièges | Conditions Ultimate avec remises par volume. Vérifier les bénéficiaires et le nombre de sièges sur le devis. | [Devis](https://actograph.io/fr/store/enterprise) |

L’échéance de maintenance Ultimate concerne les services. Le bureau laisse l’usage permanent lorsque la licence n’a pas de limite de temps. Le site calcule les 48 mois inclus à partir de l’achat et gère des prolongations sur la licence existante. Les contrôles de connexion cloud examinés ne vérifient pas cette échéance. Ne pas en déduire une garantie de service illimitée.

Pour actualiser ces indications, vérifier le catalogue et les conditions du site actograph.io, puis les valeurs de la licence émise. Un modèle de licence peut modifier les valeurs par défaut.

## Quel compte faut-il utiliser ?

| Besoin | Identité et preuve d’accès | Effet |
|---|---|---|
| Ouvrir ses chroniques sur le bureau | Compte local associé au profil du système, connecté automatiquement | Accès aux données de l’API locale dans SQLite |
| Choisir l’usage étudiant ou professionnel | Choix étudiant ou clé professionnelle sur le poste | Mode de travail mémorisé dans `access.json` |
| Consulter son profil, ses commandes et ses licences | Compte du site, avec adresse électronique ou ancien identifiant et mot de passe | Accès à l’espace client selon les liens du compte avec les ventes et licences |
| Envoyer ou récupérer une chronique | Même compte du site, connexion cloud depuis le bureau ou le mobile | Session distincte pour les transferts demandés par l’utilisateur |
| Travailler dans [ActoGraph Web](web.md) en développement local | Compte du site et vérification automatique des licences | Session propre à l’application web et chroniques sur son serveur |

Une personne peut avoir plusieurs licences dans son espace client et une seule licence active sur un poste pour son compte local. L’activation d’une clé ne connecte pas le cloud. Changer de compte cloud conserve le choix étudiant ou professionnel.

## Premier accès et changement de poste sur le bureau

1. **Au démarrage**, Electron ouvre la page de chargement. L’API crée ou retrouve `_pc-{osUser}`. L’application se connecte automatiquement puis demande l’accès enregistré. Sans choix exploitable, elle propose « Je suis étudiant·e » et « Je suis professionnel·le ».
2. **Pour les études**, sélectionner le choix étudiant. Aucune clé ni identification sur le site n’est demandée ici. Pour transférer des chroniques, se connecter séparément au cloud.
3. **Pour le travail professionnel**, retrouver la clé dans la rubrique Licences du compte du titulaire ou du bénéficiaire autorisé. La saisir en ligne et laisser le chargement se terminer. En cas de changement de poste, l’activation et le transfert des fichiers sont deux opérations distinctes.
4. **Pour changer de licence**, choisir « Changer de licence » puis « Continuer ». Le bureau retire le choix local et revient à l’écran initial. Cette action laisse les chroniques, la copie SQLite de la licence, le compte du site et les sièges en place. Prévoir une connexion pour activer la clé suivante.

Les chroniques locales restent liées au profil du système. Sur un poste partagé, changer de compte cloud ne sépare donc pas les travaux locaux des utilisateurs.

Le menu du bureau affiche en priorité l’adresse du compte cloud connecté. À défaut, il peut afficher le propriétaire connu de la licence, y compris un ancien nom en texte libre. Cette indication ne prouve pas l’identité de l’utilisateur du poste ni celle du payeur.

Voir les sources du [chargement](../front/src/pages/gateway/Loading.vue), de la [décision d’accès](../front/src/composables/use-startup-loading.ts), du [changement de licence](../front/src/pages/userspace/_components/ChangeLicenseDialog.vue), du [menu](../front/src/pages/userspace/_components/drawer/Index.vue) et du [nom du titulaire](../front/src/utils/license-owner-label.ts).

## Quel accès dans le navigateur ?

**ActoGraph Web fonctionne en développement local.** L’adresse `https://v3.actograph.io` reste la cible de déploiement. Le service n’est pas ouvert au public. La [version web locale](web.md) utilise des comptes fictifs sur un site simulé. Ne jamais y saisir de vrais identifiants.

Le formulaire utilise la [connexion du site](authentification.md#version-web). Avec le service de comptes réel, l’inscription et la récupération du mot de passe renvoient au site. L’application retrouve le profil associé à l’identifiant du site ou le crée à la première connexion. À chaque connexion, le site vérifie les licences du compte.

- **Accès professionnel** pour une licence Support ou Ultimate valide, y compris Éducation et les anciens libellés reconnus. Le compte doit être propriétaire, membre bénéficiaire ou titulaire d’un siège occupé. La facturation seule et le rôle d’administrateur ne donnent aucun droit d’usage.
- **Accès étudiant** en l’absence de licence admissible ou à son expiration. Si la vérification est indisponible, le rappel le signale et invite à se reconnecter.
- Une nouvelle connexion prend en compte les changements d’affectation ou de validité. La session dure au maximum 24 heures. Aucune saisie de clé ni activation de poste supplémentaire n’est nécessaire.

**Internet est requis pendant toute l’observation.** Les chroniques, protocoles et relevés sont stockés sur le serveur ActoGraph dans le profil web. Le compte commun ne synchronise ni la base locale du bureau, ni les fichiers du cloud, ni les données web. Pour transférer le travail vers le bureau, exporter un [fichier de chronique](chronic.md) puis l’importer sur le poste. La vidéo reste sur l’ordinateur et doit être sélectionnée de nouveau si le navigateur n’y a plus accès.

### Quitter un poste partagé

Choisir « Se déconnecter » avant de quitter le poste. Les onglets de la même session perdent l’accès aux données. Une nouvelle connexion sur un autre poste révoque la session précédente, avec effet à la prochaine requête. La fermeture d’un onglet seule ne déconnecte pas le compte. Les fichiers téléchargés restent sur l’ordinateur.

### Supprimer les données web

1. Pour conserver une copie, ouvrir chaque chronique et choisir « Exporter la chronique » pour télécharger son fichier `.jchronic`.
2. Dans les [préférences](../front/src/pages/userspace/_components/PreferencesDialog.vue), choisir « Supprimer mes données ». Saisir `SUPPRIMER` dans l’interface française puis confirmer.
3. Après confirmation du serveur, l’application efface ses préférences dans le navigateur et ferme la session. Le serveur a supprimé le profil web et ses données, y compris les chroniques déjà supprimées dans l’interface, leurs protocoles, relevés et graphes.

Le compte actograph.io, ses licences, les fichiers cloud et les chroniques du bureau restent intacts. Une prochaine connexion crée un profil web vierge. Aucun compte n’est supprimé automatiquement sur v3.actograph.io : la purge des comptes inactifs n’existe que si l’hébergeur règle une durée positive.

## Comment le compte du site est-il créé ?

Les parcours du site décrits ici et les droits ci-dessous proviennent de la revue du 17 décembre 2026. L’inscription générique redirige vers la connexion. Le téléchargement étudiant et l’achat professionnel peuvent tous deux créer ou retrouver un compte dans le même espace client.

### Téléchargement étudiant

Le formulaire `/get` enregistre l’établissement et l’adresse électronique. Si l’adresse est nouvelle, le site crée un compte ordinaire de rôle `user` et tente d’envoyer un lien de définition du mot de passe. Il ne génère pas de clé étudiante. Si le compte existe, il conserve son mot de passe et ses licences. Une nouvelle demande de téléchargement ne réinitialise rien.

Le journal des téléchargements distingue envoi effectué, adresse déjà inscrite et échec. Le lien de téléchargement peut être fourni malgré un échec de création du compte ou d’envoi. Si le message n’arrive pas, le support peut vérifier ce statut avant de proposer la récupération du mot de passe. Une rubrique Licences vide est compatible avec l’accès étudiant.

### Achat professionnel

L’acheteur, le titulaire et l’utilisateur peuvent être des personnes différentes. Le site recherche ou crée le compte du titulaire à partir de l’adresse indiquée pour la licence ou, à défaut, de celle de l’acheteur. Si le titulaire existe déjà, commencer par son compte habituel.

Dans la vente standard, le devis accepté conduit à la facture. Avec l’émission automatique activée, le service peut créer les licences dès que la facture est émise, même si le règlement reste à venir. L’administration dispose aussi de commandes d’émission manuelle et peut gérer des documents sans création de licence. Une commande de plusieurs unités peut produire plusieurs licences. Les sièges d’une organisation sont gérés séparément.

## Qui peut voir une licence et retrouver sa clé ?

L’espace client distingue la consultation de la liste des licences de l’affichage de la clé. La liste regroupe les licences sans doublon et écarte les modèles. Pour une licence existante, hors modèle et non supprimée, les droits du compte se cumulent.

| Lien du compte avec la licence | Présente dans la liste | Droit de demander la clé |
|---|---|---|
| Propriétaire direct | Oui | Oui |
| Affectation personnelle active comme titulaire ou membre | Oui | Oui |
| Seule affectation personnelle active de facturation (`billing`) | Oui | Non |
| Siège occupé par cette personne | Oui | Oui |
| Seul lien avec une organisation, sans affectation personnelle, propriété ni siège | Non | Non |

Une clé peut rester impossible à afficher si les données historiques nécessaires à sa reconstitution sont absentes, si le générateur est indisponible ou si le résultat diverge de l’empreinte enregistrée. Le droit d’afficher une clé et la validité de la licence à la date d’utilisation sont deux vérifications différentes.

Les administrateurs du site gèrent utilisateurs, organisations et licences. Ils peuvent notamment attribuer ou retirer une affectation, ajouter des sièges, les attribuer ou les libérer. Après un retrait, vérifier les autres liens éventuels du compte. Le contrôle de clé du bureau ne demande pas l’identité du compte web. Aucune déconnexion immédiate d’un poste déjà activé ne découle de ces seules opérations.

Les rôles du site régissent ses espaces. Les [rôles de l’application](../api/src/core/users/utils/user-role.enum.ts) (`user` et `admin`) appartiennent à une autre base. Aucun de ces rôles n’identifie à lui seul un client payant.

## Clients historiques et cloud

- **Compte v1.** Essayer l’adresse ou l’identifiant historique sur le site. Pour un compte importé et actif, la première connexion web réussie peut créer le nouvel accès lié au même utilisateur. Une fois la migration faite, le mot de passe actuel est celui attendu aussi pour le cloud. L’existence d’une ancienne demande étudiante archivée ne garantit ni compte actif ni licence en cours.
- **Ancienne clé.** Choisir la version professionnelle et saisir la clé existante. Vérifier son type et ses dates si elle est refusée. La [liste des libellés compatibles](license-validation.md#compatibilité-des-anciennes-licences) explique les limites de cette reprise.
- **Anciennes observations.** Importer les fichiers `.chronic` ou récupérer les chroniques déjà envoyées au cloud depuis le compte correspondant. La connexion seule ne copie pas les fichiers d’un ancien ordinateur.
- **Mot de passe oublié.** Utiliser la récupération du site ou la fenêtre de connexion cloud du bureau. Pour changer de personne sur un poste partagé, déconnecter le cloud et confirmer avant de reconnecter le compte souhaité. Les identifiants de renouvellement sont conservés localement jusqu’à la déconnexion.

Les [sessions du site et de l’application](authentification.md#cloud-actographio) sont distinctes. La connexion cloud passe par `POST /api/auth-tokens`, puis les transferts utilisent `X-Auth-Token`. Voir les [services du bureau](../front/src/services/cloud/) et [l’interface cloud](../front/src/pages/userspace/home/_components/cloud/).

## Écarts à connaître avant de répondre au client

| Question | Ce que montrent les sources |
|---|---|
| L’accès étudiant expire-t-il au bout d’un an ? | Le site affiche « Licence annuelle » sur sa page de tarifs. Le bureau indique « Valable tant que vous êtes étudiant » et enregistre uniquement le choix étudiant. Aucun renouvellement annuel automatique constaté sur le poste. |
| Une clé prouve-t-elle le paiement ? | Les conditions affichées sur le site parlent d’encaissement. Le service de vente peut émettre une licence dès la facturation. Vérifier la facture et le règlement séparément. |
| Toutes les anciennes clés fonctionnent-elles ? | Le bureau invite à réutiliser sa clé. Il exige encore une réponse compatible et une licence valide. Le site reconnaît davantage de libellés historiques pour la maintenance que le bureau pour l’activation. |
