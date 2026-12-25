<p align="center">
  <img src="front/public/actograph-icon.png" alt="" width="96">
</p>

<h1 align="center">ActoGraph</h1>

<p align="center">
  <strong>Observer une activité, la voir, la comprendre.</strong><br>
  Le logiciel d'observation pour les ergonomes, les chercheurs, les enseignants et les étudiants.
</p>

<p align="center">
  <a href="https://actograph.io/fr/download"><strong>Télécharger</strong></a> ·
  <a href="https://actograph.io/fr/get">Accès étudiant gratuit</a> ·
  <a href="https://actograph.io/fr/pricing">Acheter une licence</a> ·
  <a href="docs/product.md">Toutes les fonctionnalités</a>
</p>

![Graphe d'activité d'une préparation de commandes : lieux en frise, actions et postures en lignes](docs/images/graphe.png)

Qui fait quoi, où, dans quelle posture, pendant combien de temps ? Avec ActoGraph, vous préparez votre grille d'observation, vous relevez ce qui se passe d'un clic, et le graphe d'activité se dessine tout seul. Les statistiques suivent.

Il fonctionne sur **Windows, macOS et Linux**, sans connexion une fois installé et activé. Vos observations restent sur votre ordinateur.

## En quatre étapes

### 1. Préparez votre grille

Des catégories (action, lieu, posture…) et, dans chacune, ce que vous voulez relever. Vous pouvez aussi l'importer depuis Excel.

![Écran Protocole, avec quatre catégories et leurs observables](docs/images/protocole.png)

### 2. Observez

En direct, au chronomètre, sur une vidéo ou d'après vos notes papier. Un bouton par observable, une pause quand il en faut une, et chaque relevé reste corrigible après coup.

![Écran Observation, avec les boutons à gauche et la liste des relevés à droite](docs/images/observation.png)

### 3. Regardez le graphe

Zoomez, choisissez pour chaque catégorie des lignes, une frise ou un arrière-plan, réglez les couleurs, puis exportez en PNG, JPEG ou SVG pour votre rapport.

### 4. Mesurez

Durée, nombre d'occurrences et part du temps de chaque observable. Le mode avancé croise les catégories : combien de temps penché pendant l'emballage ?

![Écran Statistiques, avec la répartition du temps entre les actions](docs/images/statistiques.png)

<sub>Captures de la version 3.1.3, avec des données fictives ; le filigrane étudiant y est masqué. La [page produit](docs/product.md) détaille toutes les fonctionnalités.</sub>

## Gratuit pour les étudiants, sous licence pour les professionnels

| Vous êtes | Ce qu'il vous faut | |
|---|---|---|
| **Étudiant·e** | **Rien à payer, aucune clé.** Toutes les fonctionnalités, pour un usage académique non commercial. Un filigrane « Accès étudiant » apparaît sur le graphe. | [**Télécharger gratuitement**](https://actograph.io/fr/get) |
| **Professionnel·le** | **Une licence par utilisateur**, annuelle (Support, 200 € HT par an) ou permanente (Ultimate, 950 € HT). | [**Choisir une licence**](https://actograph.io/fr/pricing) |
| **École, université** | **Une licence par utilisateur** pour l'enseignement et la recherche, au tarif Ultimate Éducation : 650 € HT, usage permanent. Dans une salle informatique équipée par l'école, il faut une licence par poste. Les étudiants inscrits gardent leur accès gratuit sur leur propre poste. | [**Demander un devis**](https://actograph.io/fr/store/ultimate-education?profile=pro) |
| **Équipe, entreprise** | Ultimate Entreprise, avec un prix dégressif selon le nombre d'utilisateurs. | [**Demander un devis**](https://actograph.io/fr/store/enterprise) |

L'installeur est le même pour tous : au premier lancement, vous choisissez « étudiant·e » ou « professionnel·le ». Pour un usage professionnel, vous saisissez alors la clé reçue après l'achat.

Prix relevés en décembre 2026 ; la [page des tarifs](https://actograph.io/fr/pricing) fait foi. Une question ? [Contactez-nous](https://actograph.io/fr/contact) ou lisez [comptes et licences](docs/comptes-et-licences.md).

> **Le code est public, le logiciel n'est pas libre de droits.** Compiler ActoGraph soi-même ne dispense pas de licence pour un usage professionnel.

## Installer

1. Ouvrez la [page de téléchargement](https://actograph.io/fr/download) : elle propose l'installeur de votre système, Mac Intel ou Apple Silicon compris.
2. Lancez l'application et choisissez votre accès.
3. Ouvrez l'exemple « Faire le café » pour découvrir le logiciel en quelques minutes.

Les installeurs sont aussi dans les [GitHub Releases](https://github.com/Syllll/actograph-v3/releases/latest). Pour relever sur le terrain, il existe une application mobile, disponible sur [Google Play](https://play.google.com/store/apps/details?id=com.actograph.mobile) et sur l'[App Store](https://apps.apple.com/fr/app/id1320016064).

## En préparation

**Corriger et commenter sur le graphe.** Faites glisser un changement pour l'ajuster, posez une bulle ou une zone pour expliquer ce qui s'est passé. Chaque action s'annule, et les relevés d'origine d'une observation sont gardés.

![Graphe d'activité avec une zone et deux bulles de commentaire](docs/images/graphe-annote.png)

**Parcours.** Un nouveau type de chronique, pour raconter plusieurs années plutôt que quelques heures : emplois, formations, lieux de vie. On saisit directement sur le graphe, une année suffit.

![Un parcours professionnel fictif de 2009 à 2024, en frises de couleur](docs/images/parcours.png)

**Savoir ce qui change.** Avant de télécharger une mise à jour, lisez ce qu'elle apporte, et retrouvez l'[historique des versions](changelog/) dans l'application.

<sub>Ces nouveautés sont en test, pas encore dans la version officielle. La page produit indique [ce qui est disponible et ce qui est en test](docs/product.md#ce-qui-est-disponible-ce-qui-est-en-test).</sub>

## Documentation

| Vous voulez | À lire |
|---|---|
| Découvrir tout ce que fait ActoGraph | [Le produit](docs/product.md) |
| Apprendre à vous en servir | [Guide de l'application bureau](docs/desktop.md) |
| Comprendre les accès, les comptes et les clés | [Comptes et licences](docs/comptes-et-licences.md) |
| Trouver un guide précis | [Index de la documentation](docs/README.md) |
| Développer | [Développer ActoGraph](docs/developpement.md), puis [architecture](docs/architecture.md) |

## Développer

L'application bureau réunit une interface Quasar et Vue 3, une API NestJS et une base SQLite dans Electron. Le même dépôt contient l'[application mobile](mobile/README.md) (Capacitor) et la [version web](docs/web.md), en ligne sur [v3.actograph.io](https://v3.actograph.io).

Avec Node.js 20 et Yarn 1.22, une fois les fichiers `.env` [préparés](docs/developpement.md#préparer-le-clone) :

```bash
yarn install:all
yarn build:packages
bash scripts/dev-electron.sh
```

Le [guide de développement](docs/developpement.md) couvre la configuration, la structure du dépôt, les tests, la compilation et la publication. Pour contribuer, créez une branche depuis `main`, vérifiez vos changements et ouvrez une pull request.

## Licence

ActoGraph v3 appartient à SymAlgo Technologies. Son usage est régi par la [licence du dépôt](LICENSE) : gratuit pour les étudiants dans un cadre académique non commercial, avec une licence commerciale par utilisateur pour tous les autres usages, enseignement et recherche compris.
