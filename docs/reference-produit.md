# ActoGraph, versions, usages et offres

**Que faut-il pour travailler sur le bureau ?** L’installateur est commun aux étudiants et aux professionnels pour chaque plateforme. Au premier lancement, l’étudiant peut travailler localement sans clé. Le professionnel active une clé en ligne. Un compte du site permet de retrouver ses licences et de transférer des chroniques dans le cloud. La connexion à ce compte est indépendante de l’activation.

**ActoGraph Web est disponible pour les essais locaux avec un site simulé.** L’adresse retenue, `https://v3.actograph.io`, désigne la cible de déploiement. Le service n’est pas ouvert au public. Pour travailler dès maintenant en accès étudiant, utiliser le [bureau](desktop.md).

## Quelle application utilise la personne ?

Les numéros relevés le 17 décembre 2026 proviennent des manifestes du [bureau](../front/package.json), de son [API](../api/package.json), du [mobile](../mobile/package.json) et de la revue du site. Pour le support, vérifier la version effectivement installée ou déployée.

| Produit | Fonctions et données | Où vérifier |
|---|---|---|
| Bureau v3, version 3.1.3 | Sous Windows, macOS ou Linux, créer un protocole, observer en direct ou sur vidéo, corriger des relevés, analyser le graphe et les statistiques, exporter et échanger des chroniques. L’API et la base SQLite sont locales. | [Pages du bureau](../front/src/router/user/index.ts), [guide bureau](desktop.md) |
| ActoGraph Test, variante de recette locale | Vérifier le bureau en accès étudiant dans un profil séparé. Le cloud et le dossier des fichiers de chroniques sont ceux du bureau stable. L’activation professionnelle est désactivée et les mises à jour passent par un canal privé. | [Recette bureau](plans/20261217-recette-bureau.md), [isolation du profil](../api/config/desktop-test.ts) |
| Mobile, version 1.3.6 | Sur Android ou iOS, importer une chronique, observer, consulter les relevés et le graphe, échanger avec le cloud. Les routes mobiles ne comprennent ni activation de clé ni page de statistiques du bureau. | [Accueil mobile](../mobile/src/pages/Index.vue), [routes mobiles](../mobile/src/router/routes.ts), [services mobiles](../mobile/src/services/) |
| Site actograph.io, version 0.5.24 | Téléchargements, devis, comptes, espace client, gestion et vérification des licences, service de transfert des chroniques. La page des chroniques de l’espace client indique que la fonction est indisponible. Les transferts passent par le bureau ou le mobile. | [Comptes et licences](comptes-et-licences.md), [connexion cloud](authentification.md#cloud-actographio) |
| ActoGraph Web, en développement | La V3 réutilise les écrans du bureau en accès étudiant ou professionnel. En local, le site simulé authentifie des comptes fictifs. L’application gère ses propres sessions et chroniques. | [État de la version web](web.md) |
| Génération v1 | Ancien bureau Qt et site Symfony. Le bureau v3 importe les fichiers binaires `.chronic` et produit des `.jchronic`. La reprise des fichiers, du compte et de la clé se vérifie séparément. | [Import](../api/src/core/observations/services/observation/import/index.ts), [chroniques](chronic.md) |

## Qu’est-ce qui change selon l’accès ?

| Fonction | Bureau étudiant | Bureau professionnel | Web en développement local |
|---|---|---|---|
| Entrée dans l’application | « Je suis étudiant·e », sans clé, y compris hors ligne | « Je suis professionnel·le », première activation en ligne avec une clé | Connexion avec le compte du site, sans clé |
| Protocole, observation et analyse | Écrans communs, filigrane « Accès étudiant » sur le graphe et mention sur les statistiques | Mêmes écrans sans les mentions étudiantes | Accès professionnel automatique si le site confirme une licence valide pour le compte, accès étudiant sinon |
| Stockage des chroniques | Sur le poste | Sur le poste | Sur le serveur de l’application, par utilisateur |
| Vidéo, boutons et mini-graphe | Vidéo locale, panneaux détachables en fenêtres | Idem | Vidéo lue localement sans envoi du fichier au serveur, panneaux détachables en onglets |
| Échanges de fichiers | Imports et exports sur le poste, cloud sur connexion séparée | Idem | Sélection de fichiers et téléchargements dans le navigateur, sans transfert cloud |

Sur le bureau, les deux accès donnent les mêmes choix d’export du [graphe](../front/src/pages/userspace/analyse/_components/graph/Index.vue) (PNG, JPEG, SVG) et des [statistiques](../front/src/composables/use-statistics/use-statistics-export.ts) (Excel, et CSV pour une seule feuille). Le [filigrane](../front/src/components/student-watermark/Index.vue) est une surimpression de l’interface et la [mention statistique](../front/src/pages/userspace/statistics/Index.vue) un bandeau. Leur présence à l’écran ne garantit pas leur inclusion dans les fichiers exportés.

Les interfaces du [bureau](../front/src/services/cloud/actograph-cloud.service.ts) et du [mobile](../mobile/src/services/actograph-cloud.service.ts) limitent à dix le nombre de fichiers dans le cloud, sans distinction d’offre observée. La version web applique un [quota distinct](../api/src/core/observations/services/observation-quota.ts) de 50 chroniques actives par utilisateur par défaut. Ce seuil est configurable et reste à valider avant ouverture.

La [cible web](web.md) réutilise le frontal Quasar de la V3 compilé en application monopage (SPA) et l’API NestJS. Le déploiement prévu associe une instance de l’API à une base PostgreSQL 18 sur volume persistant. Plusieurs classes peuvent utiliser les mêmes services, chaque compte dispose de ses propres chroniques. L’adresse recommandée pour l’API est `https://v3.actograph.io/api`, sur la même origine que l’application. La version web ne propose ni activation professionnelle, ni classes, ni espace enseignant. Une seule session de travail est active par compte. La [suppression des données web](comptes-et-licences.md#supprimer-les-données-web) laisse le compte du site et ses licences en place.

## Gratuité, études et évaluation

- **Étudiant inscrit, activité académique non commerciale.** Le [texte de licence, § 1](../LICENSE) prévoit un accès gratuit. Le site demande un établissement et une adresse électronique pour le parcours étudiant. Le [choix « Je suis étudiant·e »](../front/src/pages/gateway/ChooseVersion.vue) sur le bureau fonctionne sans connexion au site. Le compte créé par le formulaire donne accès à l’espace client commun. Il n’existe pas ici de rôle étudiant ni d’espace de travail séparé par école.
- **Établissement public d’enseignement.** Le même article mentionne l’enseignement et la recherche académique non commerciaux sous les mêmes restrictions. Le catalogue propose aussi une offre payante Ultimate Éducation. Vérifier le statut de la structure, l’usage prévu et les services demandés avant de l’orienter vers une offre.
- **Usage professionnel ou commercial.** Le [texte de licence, § 2](../LICENSE) demande une licence commerciale par utilisateur et interdit le partage. Pour une commande collective, vérifier les bénéficiaires et les conditions du devis. Un siège géré dans le site ne suffit pas à préciser ces conditions.
- **Essai professionnel ou gratuité générale.** Aucun troisième choix, compteur d’essai, code d’évaluation ou produit d’essai identifié dans le démarrage et le catalogue v3. La disponibilité du téléchargement et des sources ne confère pas d’autorisation d’essai. Pour une évaluation professionnelle, demander à l’éditeur les conditions applicables. La durée limitée d’une licence ne suffit pas à en faire une offre publique d’essai.

## Offres payantes du catalogue v3

Le tableau reprend les prix HT et les durées du catalogue examiné le 17 décembre 2026. Pour répondre à un client, se reporter au devis et aux dates de sa licence.

| Offre | Public et prix de référence | Usage et services annoncés |
|---|---|---|
| Support | Professionnel, 200 € par utilisateur et par an | Licence limitée à 365 jours par défaut, renouvelable. Mises à jour, cloud, mobile et assistance pendant un an. |
| Ultimate | Professionnel, 950 € par utilisateur | Usage permanent. Mises à jour, cloud, mobile et assistance annoncés pour quatre ans. |
| Ultimate Éducation | Écoles, universités et contexte éducatif, 650 € par utilisateur | Offre payante aux conditions Ultimate. Le site émet le type `Ultimate`. |
| Ultimate Entreprise | Organisation, sur devis selon le nombre de sièges | Conditions Ultimate avec remises par volume. Vérifier les bénéficiaires et le nombre de sièges sur le devis. |

L’échéance de maintenance Ultimate concerne les services. Le bureau laisse l’usage permanent lorsque la licence n’a pas de limite de temps. Le site calcule les 48 mois inclus à partir de l’achat et gère des prolongations sur la licence existante. Les contrôles de connexion cloud examinés ne vérifient pas cette échéance. Ne pas en déduire une garantie de service illimitée.

Pour actualiser ces indications, vérifier le catalogue et les conditions du site actograph.io, puis les valeurs de la licence émise. Un modèle de licence peut modifier les valeurs par défaut.

## Écarts à connaître avant de répondre au client

| Question | Ce que montrent les sources |
|---|---|
| L’accès étudiant expire-t-il au bout d’un an ? | Le site affiche « Licence annuelle » sur sa page de tarifs. Le bureau indique « Valable tant que vous êtes étudiant » et enregistre uniquement le choix étudiant. Aucun renouvellement annuel automatique constaté sur le poste. |
| Une clé prouve-t-elle le paiement ? | Les conditions affichées sur le site parlent d’encaissement. Le service de vente peut émettre une licence dès la facturation. Vérifier la facture et le règlement séparément. |
| Toutes les anciennes clés fonctionnent-elles ? | Le bureau invite à réutiliser sa clé. Il exige encore une réponse compatible et une licence valide. Le site reconnaît davantage de libellés historiques pour la maintenance que le bureau pour l’activation. |

Pour résoudre une demande, consulter [comptes, droits et parcours client](comptes-et-licences.md) puis [validation des clés et outils de gestion](license-validation.md).
