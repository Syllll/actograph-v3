# ActoGraph Mobile

Application mobile **gratuite**, utilisable **hors ligne** pour observations comportementales, basée sur Quasar + Capacitor.

## 🎁 Gratuit et accessible

- **Aucune licence requise** - L'app mobile est entièrement gratuite
- **Sans compte pour observer** - Création, import local, relevés et graphe accessibles sans inscription
- **Stockage local** - Les chroniques sont conservées sur votre appareil ; un envoi vers le cloud est une action explicite
- **Cloud facultatif** - Une connexion et un compte sont nécessaires uniquement pour les échanges avec le cloud
- **Session du cloud** - Le mot de passe n'est pas gardé sur le téléphone. L'application garde un jeton propre au cloud, dans le stockage sécurisé, et renouvelle seule son accès. Le mot de passe est redemandé après 180 jours sans utiliser le cloud, après une déconnexion ou s'il a changé. Si le réseau ou le serveur ne répond pas, l'application garde la session et propose « Réessayer »

## Fonctionnalités

- ✅ Créer et charger des chroniques (observations)
- ✅ Observation en temps réel avec catégories et boutons
- ✅ Consultation des relevés, recherche et commentaires
- ✅ Visualisation du graphique d'activité
- ✅ Import local de fichiers `.chronic` et `.jchronic` depuis l’accueil
- ✅ Édition du protocole et de sa disposition, avec validation ou annulation
- ✅ Mode 100% offline avec SQLite

## Navigation

L'application propose 4 onglets principaux :

| Onglet | Description |
|--------|-------------|
| **Accueil** | Créer/charger une chronique, voir les statistiques |
| **Observation** | Enregistrer des relevés avec les boutons de catégories |
| **Relevés** | Consulter tous les relevés dans un tableau |
| **Graphe** | Visualiser le graphique d'activité |

## Différences avec l'application bureau

| Fonctionnalité | Mobile | Bureau |
|----------------|--------|--------|
| Fonctionnement hors ligne | ✅ | ✅ |
| Échange de chroniques par le cloud | ✅ | ✅ |
| Statistiques | ❌ | ✅ |
| Mise en forme du graphe | Réglages du bureau appliqués, sans modification | ✅ |
| Annotations du graphe | Affichage seulement | ✅ |
| Parcours, saisie manuelle | Consultation seulement | ✅ |
| Ajuster les relevés sur le graphe | ❌ | ✅ |
| Mode vidéo | Consultation des relevés, sans la vidéo | ✅ |

Les offres et leurs services sont décrits dans [comptes et licences](../docs/comptes-et-licences.md).

---

## 🚀 Setup sur une nouvelle machine

### 1. Prérequis système

- **Node.js** 18 ou 20
- **Yarn** 1.22+
- **Java JDK** 17+ (OpenJDK recommandé)
- **Android Studio** (dernière version stable)

### 2. Configuration du `.bashrc` (ou `.zshrc`)

Ajoutez ces variables d'environnement à votre fichier `~/.bashrc` :

```bash
# Android SDK (ajuster le chemin selon votre installation)
export ANDROID_HOME="$HOME/Android/Sdk"
export ANDROID_SDK_ROOT="$ANDROID_HOME"
export PATH="$PATH:$ANDROID_HOME/emulator"
export PATH="$PATH:$ANDROID_HOME/platform-tools"
export PATH="$PATH:$ANDROID_HOME/cmdline-tools/latest/bin"

# Android Studio (pour Quasar/Capacitor)
# Ajuster le chemin selon votre installation d'Android Studio
export CAPACITOR_ANDROID_STUDIO_PATH="/chemin/vers/android-studio/bin/studio.sh"
# Exemple : export CAPACITOR_ANDROID_STUDIO_PATH="$HOME/programs/android-studio/bin/studio.sh"

# Java 21+ (OBLIGATOIRE pour Capacitor 7 et le build Android en ligne de commande)
export JAVA_HOME="/usr/lib/jvm/java-21-openjdk-amd64"
```

Après modification, rechargez le fichier :
```bash
source ~/.bashrc
```

### 3. Configuration Android Studio

1. **Ouvrir Android Studio** et aller dans `Settings > Languages & Frameworks > Android SDK`
2. **Installer** les SDK Platform pour Android 15 (API 35) ou supérieur
3. **Installer** les outils : Android SDK Build-Tools, Android Emulator, Android SDK Platform-Tools
4. **Créer un émulateur** : Tools > Device Manager > Create Device
   - Recommandé : Pixel 6 avec Android 15 (API 35)

### 4. Configuration JDK dans Android Studio

Si vous avez l'erreur "Invalid Gradle JDK configuration" :
1. Dans Android Studio, cliquez sur le lien **"Use Embedded JDK"**
2. Ou allez dans `File > Settings > Build > Gradle` et sélectionnez le JDK intégré

### 5. Installation des dépendances

```bash
# Depuis la racine du monorepo
yarn install

# Ou depuis le dossier mobile
cd mobile
yarn install
```

---

## 💻 Développement

### Mode développement Android

```bash
cd mobile
yarn dev
# ou
./node_modules/.bin/quasar dev -m capacitor -T android
```

Quasar va :
1. Compiler l'application Vue.js
2. Démarrer un serveur de développement
3. Demander quelle IP utiliser (appuyer sur Entrée pour accepter)
4. Ouvrir Android Studio automatiquement
5. Lancer l'app sur l'émulateur

### Mode développement iOS (macOS uniquement)

```bash
yarn dev:ios
# ou
quasar dev -m capacitor -T ios
```

### Résolution de problèmes courants

#### L'app affiche un écran blanc ou le logo Quasar
- Vérifiez que le serveur de dev est bien démarré
- Vérifiez que l'émulateur peut accéder à l'IP de votre machine
- Essayez de relancer avec un "Cold Boot" de l'émulateur

#### "Channel is unrecoverably broken"
- Faites un Cold Boot de l'émulateur (Device Manager > 3 points > Cold Boot Now)
- Ou désinstallez l'app : `adb uninstall com.actograph.mobile`

#### Erreur Gradle JDK
- Dans Android Studio, cliquez sur "Use Embedded JDK"

#### Nettoyer le cache
```bash
cd mobile
rm -rf src-capacitor/android/app/build src-capacitor/android/.gradle node_modules/.cache .quasar
npx cap sync android
```

---

## 📦 Build

Les builds Android peuvent être lancés **sans ouvrir Android Studio**, directement en ligne de commande.

### Build rapide (depuis `mobile/`)

```bash
cd mobile

# APK de debug
yarn build:apk

# APK release signé
yarn build:apk:release

# AAB release signé (pour le Play Store)
yarn build:aab
```

Les fichiers générés se trouvent dans :
- APK debug : `src-capacitor/android/app/build/outputs/apk/debug/`
- APK release : `src-capacitor/android/app/build/outputs/apk/release/`
- AAB release : `src-capacitor/android/app/build/outputs/bundle/release/`

### Build complet (depuis la racine du projet)

Le script `scripts/build-android.sh` gère tout automatiquement : build des packages partagés, installation des dépendances, build Quasar, et build Gradle.

```bash
# APK de debug
bash scripts/build-android.sh

# APK release signé
bash scripts/build-android.sh release

# AAB release signé (Play Store)
bash scripts/build-android.sh release --aab

# Build debug + installer sur device/émulateur connecté
bash scripts/build-android.sh debug -i

# Aide
bash scripts/build-android.sh --help
```

Le script copie automatiquement le fichier final dans `mobile/actograph-mobile-{debug|release}.{apk|aab}`.

### Build iOS (macOS uniquement)

Le projet Xcode est versionné dans `src-capacitor/ios/`. Il utilise le Bundle ID iOS historique `com.symalgo-tech.actograph`, distinct de l'identifiant Android `com.actograph.mobile`. Installer Xcode 26 ou supérieur, CocoaPods et les dépendances Yarn, puis importer un certificat **Apple Distribution** et un profil de provisioning **App Store** pour `com.symalgo-tech.actograph`. Avec `IOS_TEAM_ID` et `IOS_PROVISIONING_PROFILE_NAME` définis :

```bash
bash scripts/build-ios.sh
```

Le script produit `mobile/actograph-mobile-release.ipa`. La configuration des secrets CI et les tags `-mobile`, `-android` et `-ios` sont décrits dans [Déploiement](../docs/deployment.md).

### Build avec Android Studio (legacy)

```bash
yarn build
# ou
quasar build -m capacitor -T android
```

Cette commande ouvre Android Studio pour lancer le build manuellement.

### Configuration de la signature release

Pour produire des APK/AAB signés (nécessaire pour le Play Store), il faut configurer un keystore.

#### 1. Générer le keystore (une seule fois)

```bash
keytool -genkey -v \
  -keystore mobile/src-capacitor/android/app/actograph-release.jks \
  -alias actograph \
  -keyalg RSA -keysize 2048 \
  -validity 10000
```

> ⚠️ **Conservez précieusement** le fichier `.jks` et les mots de passe. Si vous les perdez, vous ne pourrez plus publier de mise à jour sur le Play Store avec la même clé.

#### 2. Créer le fichier de configuration

```bash
cd mobile/src-capacitor/android
cp keystore.properties.example keystore.properties
```

Puis remplissez les mots de passe dans `keystore.properties` :

```properties
storeFile=actograph-release.jks
storePassword=VOTRE_MOT_DE_PASSE
keyAlias=actograph
keyPassword=VOTRE_MOT_DE_PASSE
```

> Les fichiers `keystore.properties`, `*.jks` et `*.keystore` sont gitignorés. Ne les commitez **jamais**.

#### 3. Vérifier

```bash
# Un build release signé devrait maintenant fonctionner :
bash scripts/build-android.sh release
```

### Publication automatique

Depuis la racine du monorepo, `bash scripts/publish.sh prod mobile` incrémente la version mobile et pousse un tag `prod-vX.Y.Z-mobile`. La CI envoie alors l'AAB sur la piste production Android de `com.actograph.mobile` et soumet l'IPA à l'App Review pour l'app iOS existante `com.symalgo-tech.actograph`, avec publication après approbation. `preprod mobile` vise la piste Android de test ouvert et téléverse l'IPA iOS sans la soumettre. Les tags `prod android` et `prod ios` ciblent chaque plateforme séparément. Le détail des secrets est dans [docs/deployment.md](../docs/deployment.md).

### Build iOS

```bash
yarn build:ios
# ou
quasar build -m capacitor -T ios
```

---

## 📁 Structure du projet

```
mobile/
├── src/
│   ├── boot/               # Fichiers de démarrage (i18n, capacitor, database)
│   ├── components/         # Composants Vue réutilisables
│   ├── composables/        # Composables Vue (useChronicle, useObservation)
│   ├── css/               # Styles SCSS
│   ├── database/          # Couche SQLite
│   │   ├── sqlite.service.ts
│   │   └── repositories/
│   ├── i18n/              # Internationalisation
│   ├── layouts/           # MainLayout avec navigation
│   ├── pages/             # Pages de l'application
│   │   ├── Index.vue      # Accueil
│   │   ├── observation/   # Page d'observation
│   │   ├── readings/      # Page des relevés
│   │   ├── graph/         # Page du graphique
│   │   └── settings/      # Paramètres
│   ├── router/            # Configuration du routeur
│   └── services/          # Services métier
├── src-capacitor/         # Configuration Capacitor
│   ├── capacitor.config.json  # ⚠️ Config principale (pas de .ts !)
│   └── android/           # Projet Android natif
├── public/                # Assets statiques
├── quasar.config.js       # Configuration Quasar
└── package.json
```

### ⚠️ Important : Configuration Capacitor

Utilisez **uniquement** `capacitor.config.json` (pas de fichier `.ts`).
Capacitor priorise le `.ts` sur le `.json`, ce qui peut causer des confusions.

---

## 🎨 Icônes et Splashscreens

Les icônes de l'application sont gérées avec **Icon Genie CLI**, l'outil officiel de Quasar.

### Image source

L'icône source se trouve dans `public/app-icon.png`. Pour une qualité optimale, utilisez une image **carrée** d'au moins **1024x1024 pixels** (idéalement 1240x1240).

### Générer l'icône source "AG"

L'icône "AG" est générée automatiquement avec un script Python pour garantir que le texte soit assez petit pour éviter que le cercle Android ne coupe les lettres :

```bash
cd mobile
python3 scripts/generate-icon.py
```

Ce script génère une icône 1024x1024 pixels avec le texte "AG" en orange centré et de taille réduite (28% de la taille de l'icône) pour laisser d'importantes marges blanches. Si vous devez ajuster la taille du texte, modifiez la valeur `0.28` dans le script (ligne 33).

### Installation de Icon Genie

```bash
npm install -g @quasar/icongenie
```

### Régénérer les icônes

Pour mettre à jour les icônes après modification de l'image source :

```bash
cd mobile
icongenie generate -i public/app-icon.png -m capacitor
```

Cette commande génère automatiquement :
- **Icônes Android** : `ic_launcher.png`, `ic_launcher_round.png`, `ic_launcher_foreground.png` (toutes densités)
- **Splashscreens Android** : Portrait et paysage (toutes densités)
- **Icônes iOS** : Toutes les tailles requises par l'App Store
- **Splashscreens iOS** : Format universel 2732x2732

### Options utiles

```bash
# Sans rogner l'image (garde les marges)
icongenie generate -i public/app-icon.png -m capacitor --skip-trim

# Avec une couleur de fond spécifique pour le splashscreen
icongenie generate -i public/app-icon.png -m capacitor --splashscreen-color "#ffffff"

# Avec un logo différent pour le splashscreen
icongenie generate -i public/app-icon.png -b public/splash-bg.png -m capacitor
```

### Fichiers générés

Les icônes sont générées dans :
- `src-capacitor/android/app/src/main/res/mipmap-*/` (icônes Android)
- `src-capacitor/android/app/src/main/res/drawable*/` (splashscreens Android)
- `src-capacitor/ios/App/App/Assets.xcassets/` (icônes et splashscreens iOS)

> 📖 Documentation complète : https://quasar.dev/icongenie/introduction

---

## 🏗️ Architecture

L'application utilise :
- **Quasar Framework** : UI et framework Vue.js 3
- **Capacitor** : Bridge natif pour Android/iOS
- **SQLite** : Base de données locale (@capacitor-community/sqlite)
- **@actograph/core** : Logique métier partagée (import, validation)
- **@actograph/graph** : Composant de visualisation du graphique

### Couleurs (cohérentes avec le frontend)

| Couleur | Valeur | Usage |
|---------|--------|-------|
| Primary | `#1f2937` | Header, footer |
| Accent | `#f97316` | Boutons principaux, highlights |
| Secondary | `#64748b` | Textes secondaires |
| Positive | `#10b981` | Succès, démarrage |
| Negative | `#ef4444` | Erreurs, arrêt |
| Warning | `#f59e0b` | Pause, attention |

---

## 🗄️ Base de données SQLite

Le schéma de base de données comprend :
- `observations` : Observations comportementales
- `protocols` : Protocoles d'observation
- `protocol_items` : Catégories et observables
- `readings` : Données enregistrées

Les migrations sont gérées automatiquement au démarrage de l'application.

---

## 📦 Dépendance aux packages partagés

Cette application utilise :

### @actograph/core
- Parser les fichiers `.chronic` (Chronic v1)
- Parser les fichiers `.jchronic` (JSON)
- Valider les données d'observation

### @actograph/graph
- Afficher le graphique d'activité
- Visualisation des relevés dans le temps


## Vérifications de régression mobile

Après installation des dépendances de `mobile` et `packages/core` :

```bash
cd mobile
yarn test
yarn lint
```

Les tests réutilisent Jest/ts-jest de `packages/core` et SQL.js fourni par la dépendance SQLite. Ils exécutent les migrations et repositories mobiles dans une base éphémère pour vérifier les sessions successives, l’arrêt en pause, les écritures atomiques, les renommages historiques, l’édition annulable, l’import et la disposition adaptative. Ils ne remplacent pas les essais Android/iOS sur appareil.

`yarn test` lance ces régressions dans deux processus distincts, avec les fuseaux `Europe/Paris` et `America/Toronto`, pour vérifier les changements d’heure et le mélange de dates locales et UTC.

Les nouveaux relevés sont enregistrés en UTC (`2026-10-25T01:10:00.000Z`), y compris les lots, les dates importées et les corrections automatiques. Les nouvelles chroniques mémorisent le fuseau IANA de l’appareil dans `observation.meta.timeZone` (par exemple `Europe/Paris`). Le mobile et le bureau utilisent ce fuseau pour les heures de calendrier affichées, indépendamment du fuseau de l’appareil qui ouvre la chronique. Les durées et le mode chronomètre restent calculés sur les instants, sans conversion d’affichage.

Les imports `.jchronic` et les échanges cloud conservent les métadonnées d’origine, notamment `timeZone`, et les clés inconnues. Les exports `.jchronic` normalisent toutes les dates en UTC, y compris les anciennes dates locales, pour préserver les instants interprétés par l’appareil lors du transfert ; ils ne réécrivent pas les données en base. Une duplication sans relevés crée une nouvelle observation et prend le fuseau de l’appareil actuel. Les anciennes chroniques sans fuseau, ou avec un fuseau invalide, gardent l’affichage local historique ; on ne leur attribue pas un fuseau supposé. Leurs dates locales existantes restent lisibles avec les nouveaux relevés UTC, sans migration des données. Les fichiers `.chronic` historiques restent importables.

Le tri et la recherche du dernier relevé comparent les instants, puis les identifiants en cas d’égalité. Le garde-fou contre une horloge réellement corrigée vers le passé compare lui aussi les instants ; il ne décale aucun relevé lors d’un changement d’heure normal.

Une heure saisie sans décalage pendant l’heure répétée reste ambiguë. Lors de l’édition d’un relevé existant sur bureau, le passage d’origine est conservé. Les anciennes données approximatives ne sont pas réécrites.

Les noms d’observables sont uniques dans tout le protocole, car les fichiers et relevés les référencent par nom. Un renommage met à jour les relevés de la chronique dans la même transaction. La suppression d’un élément déjà utilisé est refusée : dupliquez la chronique sans relevés pour créer une variante du protocole.
