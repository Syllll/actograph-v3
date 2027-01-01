# Déploiement

Ce document couvre le web, le bureau et le mobile. Pour **tester sans publier**, voir le [plan de recette bureau isolée](plans/20261217-recette-bureau.md) et le [guide web](web.md). Pour préparer un build bureau local, consulter le [guide de développement](developpement.md) et le [guide Electron](electron-desktop-build.md).

## Choisir une cible et un canal

**Pour livrer uniquement le bureau Test, utiliser `vX.Y.Z_desktop-test`.** Remplacer `X.Y.Z` par le prochain numéro de version disponible. Par exemple, `v3.1.6_desktop-test` ne demande aucune livraison stable, web ou mobile. Fusionner sur `main` ou créer le tag seulement en local ne lance aucune livraison.

### Lire un tag

Dans `v3.1.6_mobile_desktop-test_web`, le premier bloc donne la version commune. Chaque bloc après un trait de soulignement `_` est une destination complète. Le trait d’union de `desktop-test` fait partie de son nom. **Ce tag envoie le mobile et le web en production.** L’ordre des blocs est libre.

| Cible | Destination |
|---|---|
| `desktop-test` | ActoGraph Test sur Linux x64, Windows x64, Mac Intel et Apple Silicon. Bandeau orange « VERSION DE TEST », profil et mises à jour privés. |
| `desktop` | Bureau stable sur les mêmes plateformes, installateurs et mises à jour publics sur GitHub. |
| `mobile` | Les deux plateformes mobiles en production. Équivaut à `android_ios`. |
| `android` | Google Play, piste de production. |
| `ios` | Soumission à Apple, publication après approbation. |
| `web` | Application web de production. Nécessite le serveur et l’environnement `web-prod` activé. |

| Exemple | Effet |
|---|---|
| `v3.1.6_desktop-test` | Bureau Test seulement. |
| `v3.1.6_desktop` | Bureau stable seulement. |
| `v3.1.6_desktop_mobile_web` | Bureau, mobile et web en production. |
| `v3.1.6_web_desktop-test` | Web en production et bureau Test. |
| `v3.1.6_desktop_desktop-test` | Deux builds bureau distincts. Seul le stable alimente la release publique. |
| `v3.1.6_android_web` | Android et web en production. iOS est exclu. |

Le [parseur](../scripts/release-tag.sh) refuse **tout le tag** si une cible est inconnue, vide, répétée ou redondante. Le workflow refuse par exemple `v3.1.6_desktop_test`, `v3.1.6_mobile_android`, `v3.1.6_web-test` et `v3.1.6_mobile-test`. Ces deux derniers noms ne sont pas activés. Un tag sans cible, comme `v3.1.6`, ne déclenche pas ce workflow. Écrire trois entiers sans zéros initiaux. Pour le mobile, les valeurs mineure et corrective doivent rester sous 100.

### Déployer depuis main

1. Vérifier la révision, le dernier numéro livré sur **chaque destination choisie** et les prérequis. Une même version ne doit pas être redéployée sur la même destination. Le nom du tag est public, même pour les paquets privés.
2. Pour toute combinaison contenant `desktop-test`, vérifier dans **Settings > Environments > desktop-test > Deployment branches and tags** que la règle de type **Tag** `v*_desktop-test` est présente. Elle couvre toutes les versions de test, sans ajout à chaque livraison. Un tag mixte qui ne finit pas par `_desktop-test` (par exemple `v3.1.6_desktop-test_web`) demande sa propre règle. Le job web d’un tag mixte peut démarrer même si le bureau Test est bloqué.
3. Pour un tag bureau ou web, **écrire le [changelog](#changelog-obligatoire)** `changelog/X.Y.Z.json`, y lister dans `targets` toutes les cibles du tag, le vérifier avec `bash scripts/changelog.sh check X.Y.Z desktop-test` (les cibles à publier), le commiter et le faire arriver sur `main`. Un tag purement mobile passe directement à l'étape suivante, sauf si le fichier de son numéro existe déjà : il doit alors lister `mobile`.
4. Prévisualiser le tag. Ce bloc ne publie rien. Choisir un numéro neuf avant de le réutiliser. La prévisualisation est refusée si l'entrée manque ou n'est pas valide.

```bash
git switch main
git pull --ff-only origin main
git status --short
tag=v3.1.6_desktop-test
bash scripts/release-tag.sh parse "$tag"
bash scripts/publish.sh "$tag"
```

Pour ce seul canal, contrôler `DESKTOP_TEST=true`, `DESKTOP_STABLE=false`, `WEB=false`, `ANDROID=false` et `IOS=false`. L’indicateur général `DESKTOP=true` signifie qu’au moins une compilation bureau est demandée. Relire le SHA affiché.

5. **Envoyer le tag** uniquement après ces vérifications. Cette commande crée le tag sur HEAD et pousse uniquement ce tag. Elle exige des fichiers suivis propres et un dossier `changelog/` entièrement commité.

```bash
bash scripts/publish.sh "$tag" --push
```

6. Surveiller [Build and Publish Release](https://github.com/Syllll/actograph-v3/actions/workflows/publish.yml). Les jobs hors périmètre sont ignorés. La CI écrit la version du tag dans les copies de compilation, sans modifier les versions de `main`. Les livraisons peuvent réussir ou échouer séparément. Un échec ne retire pas ce qui est déjà livré.
7. Pour `desktop-test`, terminer la [publication privée](test-native-updates.md#construction-et-publication). Le tag lance les quatre compilations. Les postes voient la nouvelle version une fois le manifeste signé et installé pour leur plateforme. Dès la 3.1.7, transmettre uniquement le lien privé de l’installateur. Les mises à jour sont proposées au démarrage sans mot de passe ni fichier supplémentaire. Pour `web`, vérifier les [prérequis du serveur](#version-web).

En cas d’erreur, lire les journaux avant de relancer uniquement les jobs en échec. Un échec du push peut laisser un tag local. Comparer `git rev-parse "$tag"` et `git ls-remote origin "refs/tags/$tag"`. Ne jamais déplacer un tag publié. Une correction de code nécessite une nouvelle version. Pour une promotion ultérieure du bureau Test vers le bureau stable, [écrire une entrée `desktop` sous un nouveau numéro](#promouvoir-une-version-de-test), vérifier le SHA et créer un autre tag portant la cible `desktop` après validation. Le tag de test ne devient jamais stable par lui-même.

### Compatibilité

Les anciens tags `desktop-vX.Y.Z-test`, `web-vX.Y.Z-prod` et `web-vX.Y.Z-test` restent reconnus. Le dernier nécessite un environnement de test web séparé. Sa présence dans le code ne signifie pas qu’un site de test existe. Le circuit historique `preprod-vX.Y.Z` est une préversion publique du bureau stable, avec le profil de la stable. Utiliser `desktop-test` pour une installation isolée.

## Changelog obligatoire

Chaque version du bureau ou du web a son fichier `changelog/X.Y.Z.json`, où `X.Y.Z` est le numéro du tag. Il dit aussi où la version est publiée (`targets`). L'application, le site, la release GitHub et le flux public le reprennent. Le fonctionnement détaillé est dans [historique des versions](features/historique-des-versions.md).

### Quoi écrire

- Un titre, un résumé des grandes nouveautés, puis le détail (nouveautés, améliorations, corrections), **en français et en anglais**.
- Pour des utilisateurs non techniques, en texte brut : format et règles dans [changelog/README.md](../changelog/README.md).
- Tout ce qui a changé sur `main` depuis la version précédente de la même cible.

### Cibles

Le champ `targets` de l'entrée doit lister **toutes les cibles du tag**. Une entrée peut en lister d'autres, publiées par un autre tag du même numéro.

| Cible du tag | Dans `targets` | Où la version apparaît |
|---|---|---|
| `desktop` (aussi `prod-vX.Y.Z`) | `desktop` | application de bureau diffusée à tous, site |
| `desktop-test` (aussi `desktop-vX.Y.Z-test`) | `desktop-test` | ActoGraph Test |
| `web` (aussi `web-vX.Y.Z-prod`) | `web` | application web, site |
| `mobile`, `android`, `ios` | `mobile` | nulle part pour l'instant |

- **Chaque application ne montre que les versions de sa propre cible** : ActoGraph Test ne liste pas les versions `desktop`, et l'inverse. La fenêtre de mise à jour suit la même règle.
- `vX.Y.Z_desktop_web` demande `"targets": ["desktop", "web"]`. Si le même numéro part en deux tags (le bureau, puis le web), ajouter la seconde cible à l'entrée, sur `main`, avant le second tag.
- L'ancienne préversion `preprod-vX.Y.Z` du bureau et un déploiement web de test (`web-vX.Y.Z-test`) n'exigent que l'existence de l'entrée, quelles que soient ses cibles : ils ne sont publiés pour personne, et `web` désigne la production.
- Le site affiche une version web dès que son entrée arrive sur `main` (une version du bureau attend, elle, sa release). **Commiter une entrée `web`, ou ajouter `web` à une entrée, juste avant le tag web.**
- Un tag seulement mobile n'exige pas d'entrée. Si le fichier de son numéro existe, il doit lister `mobile`.
- L'application web ne liste que les versions `web`. La première est la 3.2.0.

### Promouvoir une version de test

1. Choisir un **nouveau numéro**.
2. Écrire son entrée, avec `"targets": ["desktop"]` (et `web` si le tag le publie aussi), qui regroupe tout ce qu'apportent les entrées de test depuis la version `desktop` précédente. Ne pas ajouter `desktop` à une entrée de test : ses lecteurs n'auraient qu'une partie des changements.
3. La commiter sur `main`, puis vérifier que le code à publier est bien celui qui a été validé en test (`git diff <tag-de-test> HEAD --stat`).
4. Créer le tag `desktop` (ou `web`) avec ce nouveau numéro, sous la forme explicite `vX.Y.Z_desktop`.

Le numéro d'une version diffusée à tous doit dépasser celui de toutes les versions de test déjà publiées. Le circuit historique `publish.sh prod` calcule le sien à partir de `front/package.json` (3.1.3 sur `main`, alors que les versions de test ont dépassé 3.1.15) : ne pas l'utiliser pour cette promotion.

### Ce qui est refusé

- `bash scripts/publish.sh <tag>` (aperçu et `--push`) et `publish.sh prod|preprod …` s'arrêtent si l'entrée manque, n'est pas valide, ou ne liste pas une cible du tag. L'envoi exige en plus que l'entrée de la version soit commitée : la CI ne voit que les fichiers commités.
- La CI refait le même contrôle : le job `parse` de [publish.yml](../.github/workflows/publish.yml), dont dépendent les builds et déploiements, et le job `target` de [web-deploy.yml](../.github/workflows/web-deploy.yml). Un tag refusé est déjà poussé : ne pas le déplacer, corriger et publier un nouveau numéro.

```bash
bash scripts/changelog.sh check 3.1.16 desktop-test  # les cibles à publier
bash scripts/changelog.sh check-tag v3.1.16_desktop-test
```

### Flux public et release GitHub

- [pages.yml](../.github/workflows/pages.yml) génère le [flux public](https://syllll.github.io/actograph-v3/changelog.json) à chaque changement de `changelog/` (ou de `scripts/changelog.sh`) sur `main`. Une seule entrée invalide fait échouer la publication des pages.
- L'application bureau lit ce flux quand elle propose une mise à jour. La page [Historique des versions](https://actograph.io/fr/release-notes) du site actograph.io lit le même.
- **Le flux est public et contient toutes les cibles**, dès leur arrivée sur `main` : toutes les entrées, sauf celles publiées pour ActoGraph Test seulement, dont il garde les 30 plus récentes. Le filtrage se fait chez celui qui lit. Sa génération échoue au-delà de 400 Kio.
- Le flux ajoute à chaque entrée un champ `channel` (`stable` si elle liste `desktop` ou `web`, sinon `test`), calculé, pour les applications publiées avant les cibles (ActoGraph Test 3.1.16). Ne pas l'écrire dans les fichiers.
- La release GitHub du bureau (stable et préversion) prend pour texte l'entrée de la version, en français puis en anglais (`bash scripts/changelog.sh notes X.Y.Z`).

## Circuits historiques du bureau et du mobile

Le bureau est distribué par la CI GitHub Actions, déclenchée par les tags `prod-v*` ou `preprod-v*`. Un simple commit/push sur `main` ne publie pas d'installeur. Docker Compose concerne le mode web, pas l'installation bureau. Les versions de `api/package.json` et `front/package.json` sont les versions bureau. Le manifeste racine et les packages partagés gardent leur version indépendante.

### Déclenchement

Ces tags déclenchent le pipeline historique.

| Tag | Canal | Build |
|-----|-------|-------|
| `prod-vX.Y.Z` ou `prod-vX.Y.Z-desktop` | production | bureau Electron |
| `preprod-vX.Y.Z` ou `preprod-vX.Y.Z-desktop` | préproduction | bureau Electron, release GitHub en prerelease |
| `prod-vX.Y.Z-mobile` | production | Android (Play production) et iOS (soumission App Review, publication après approbation) |
| `preprod-vX.Y.Z-mobile` | préproduction | Android (Play beta) et téléversement iOS vers App Store Connect |
| `prod-vX.Y.Z-android` / `preprod-vX.Y.Z-android` | selon préfixe | Android uniquement |
| `prod-vX.Y.Z-ios` / `preprod-vX.Y.Z-ios` | selon préfixe | iOS uniquement : soumission App Review en `prod`, téléversement en `preprod` |
| `prod-vX.Y.Z-desktop-mobile` | production | bureau, Android et iOS |
| `preprod-vX.Y.Z-desktop-mobile` | préproduction | bureau, Android et iOS |

`bash scripts/publish.sh prod` produit le même tag que `bash scripts/publish.sh prod desktop`.

### Script de publication

**Attention, ces commandes historiques publient immédiatement.** Elles modifient les versions, créent un commit et poussent le tag. Pour le bureau, l'entrée [changelog](#changelog-obligatoire) du **numéro suivant** doit déjà être commitée, avec `desktop` dans ses cibles pour `prod` (et `mobile` pour `desktop-mobile`). Le script contrôle le tag exact qu'il va pousser avant de modifier quoi que ce soit.

```bash
# Bureau en production, incrément patch (défaut). Équivaut à : prod desktop
bash scripts/publish.sh prod

# Bureau en production, incrément choisi
bash scripts/publish.sh prod major
bash scripts/publish.sh prod minor
bash scripts/publish.sh prod patch

# Les deux plateformes mobiles, Android seul, iOS seul, ou bureau + mobile
bash scripts/publish.sh prod mobile
bash scripts/publish.sh prod android
bash scripts/publish.sh preprod ios
bash scripts/publish.sh preprod desktop-mobile patch
```

### Ce que fait le script

1. **Vérification des versions** : le bureau compare frontend et API. Le mobile compare `mobile/package.json` et `mobile/src-capacitor/package.json`. `desktop-mobile` exige que les trois lignes soient déjà au même numéro.
2. **Vérification des tags existants** : compare avec les tags du même canal qui embarquent la même plateforme. Un tag `-mobile` compte pour Android et iOS.
3. **Contrôle du changelog** (cibles avec bureau) : calcule le nouveau numéro et exige son entrée, commitée
4. **Incrémentation de version** : met à jour les `package.json` de la cible
5. **Commit et push** : crée un commit avec la nouvelle version et le pousse sur le dépôt distant
6. **Création du tag** : `prod-vX.Y.Z` pour le bureau. Le suffixe `-mobile`, `-android`, `-ios` ou `-desktop-mobile` sélectionne les autres cibles. Le canal `preprod` remplace le préfixe `prod`.
7. **Push du tag** : pousse le tag pour déclencher `.github/workflows/publish.yml`

### Pipeline CI/CD

La publication signée des mises à jour privées d’ActoGraph Test reste une opération distincte du workflow GitHub. Consulter les procédures [Linux](test-linux-updates.md) et [Windows et macOS](test-native-updates.md).

Le workflow `.github/workflows/publish.yml` lit le tag (`scripts/release-tag.sh`), puis lance les jobs demandés. Le bureau stable et sa préversion utilisent l'environnement GitHub `deploy`, là où sont les certificats Electron. Les jobs Android et iOS utilisent `deploy` en production et `preprod` en préproduction.

Le bureau produit les installeurs Electron et une release GitHub. Le canal `preprod` marque cette release comme préversion. Il conserve le même identifiant de paquet, les chemins de données et la même source de mises à jour. Ce marquage seul ne garantit ni la coexistence des installations ni l’isolation des comptes et fichiers. Le [plan de recette bureau](plans/20261217-recette-bureau.md) décrit les protections de la variante isolée et les vérifications avant diffusion.

La matrice bureau utilise `macos-15` pour Apple Silicon et `macos-15-intel` pour Intel. GitHub a retiré les images macOS 14 le 2 novembre 2026 ; voir les [images prises en charge](https://github.com/actions/runner-images#available-images). Les chemins des artefacts macOS suivent ces labels. Avant de publier une release bureau, la CI vérifie la présence des dix fichiers attendus : les quatre distributions, le blockmap Windows et les cinq métadonnées de mise à jour. Un fichier absent ou vide bloque la publication.

### Diagnostic de notarisation macOS et reprise

Le workflow manuel `desktop-notary-check.yml` vérifie l'accès à `notarytool`
avec les deux méthodes configurées dans l'environnement `deploy` : Apple ID
et clé API App Store Connect. Il ne construit ni ne publie d'application,
et ne journalise pas les secrets ni l'historique des soumissions.

```bash
gh workflow run desktop-notary-check.yml --ref main
gh run list --workflow desktop-notary-check.yml --limit 1
gh run view <run-id> --log-failed
```

Une erreur JSON d'`@electron/notarize` peut masquer la réponse réelle d'Apple.
Si le diagnostic affiche HTTP 403 avec « A required agreement is missing or
has expired », le titulaire du compte (Account Holder) doit accepter l'accord
demandé sur [Apple Developer](https://developer.apple.com/account/).
Apple précise que [le titulaire signe les accords mis à jour pour son équipe](https://developer.apple.com/help/account/access/roles/).
Changer de méthode d'authentification ne résout pas cet accord manquant.

La CI desktop utilise désormais l’authentification App Store Connect par clé d’équipe pour la notarisation. Elle prépare le fichier `.p8` dans `RUNNER_TEMP` avec des permissions `0600`, puis le supprime dans le nettoyage `always`. Les variables Apple ID sont explicitement vides pendant le build pour éviter leur priorité dans electron-builder 24. Le fallback Apple ID reste disponible pour les builds locaux. La signature Developer ID SymAlgo, le hardened runtime, Gatekeeper et `xcrun stapler validate` restent obligatoires avant publication. Les deux méthodes de connexion sont distinguées dans le diagnostic ; la réussite de l’API n’est pas assimilée à celle d’Apple ID.

Après résolution et réussite du diagnostic, relancer **tout** le workflow de
publication existant, car l'échec d'une plateforme peut annuler les autres :

```bash
gh run rerun <publication-run-id>
```

Ne pas relancer `scripts/publish.sh` pour cette reprise : le tag existe déjà et
le script créerait une nouvelle version. Vérifier ensuite la réussite de toutes
les plateformes, la publication effective de la release GitHub, ses installeurs
et ses fichiers de mise à jour. Un tag poussé ou un build Linux réussi ne suffit
pas à confirmer la mise en production.

### Android

`bash scripts/publish.sh prod android` publie Android seul ; `prod mobile` déclenche Android et iOS :

1. Il incrémente `mobile/package.json` et `mobile/src-capacitor/package.json`, puis pousse le tag correspondant.
2. La CI réécrit cette version dans les deux `package.json`. Gradle en déduit `versionName` et `versionCode` (`major * 10000 + minor * 100 + patch`, donc `0.0.96` donne `96`).
3. Java 21 et les lockfiles Yarn figés sont utilisés pour produire `mobile/actograph-mobile-release.aab`, signé avec le keystore, via `scripts/build-android.sh release --aab`.
4. `scripts/verify-android-16k.sh` contrôle l'alignement ZIP de l'AAB et les segments ELF de toutes les bibliothèques natives. La publication s'arrête si la compatibilité avec les pages mémoire de 16 Ko n'est pas démontrée.
5. L'AAB est envoyé sur l'application `com.actograph.mobile`. La piste est `production` pour `prod`, et `beta` (test ouvert) pour `preprod`.
6. Le même AAB est joint à la release GitHub.

Secrets des environnements `deploy` et `preprod` :

| Secret | Rôle |
|--------|------|
| `ANDROID_KEYSTORE_BASE64` | keystore d'envoi, fichier `actograph-release.jks` |
| `ANDROID_KEYSTORE_PASSWORD` | mot de passe du keystore |
| `ANDROID_KEY_ALIAS` | alias de la clé |
| `ANDROID_KEY_PASSWORD` | mot de passe de la clé |
| `PLAY_SERVICE_ACCOUNT_JSON` | clé du compte `actograph-play-service-account@actograph-play.iam.gserviceaccount.com` |

La protection automatique de Google Play, active sur la fiche, refuse un AAB dont `minSdkVersion` est inférieur à 24 (Android 7) : c'est la valeur de `mobile/src-capacitor/android/variables.gradle`.

Le `versionCode` envoyé doit être strictement supérieur à celui déjà présent sur Play. Le script refuse aussi de recréer un tag qui existe déjà.
Avec cette formule, les composantes `minor` et `patch` doivent rester inférieures à 100 ; après `0.0.99`, utiliser un incrément `minor` plutôt qu'un `patch`.

### iOS

`bash scripts/publish.sh preprod ios` crée une release iOS seule. `-mobile` et `-desktop-mobile` lancent le même job iOS en plus des autres cibles.

1. Le runner `macos-26` utilise Xcode 26 et CocoaPods pour synchroniser le projet Capacitor versionné dans `mobile/src-capacitor/ios/`.
2. `scripts/build-ios.sh` construit les packages partagés, l'application Quasar, une archive Xcode signée et `mobile/actograph-mobile-release.ipa`. `MARKETING_VERSION` vient du tag ; `CURRENT_PROJECT_VERSION` suit la formule `major * 10000 + minor * 100 + patch`.
3. La CI envoie l'IPA à App Store Connect avec une clé API. En `preprod`, le build reste disponible dans App Store Connect : l'affectation à un groupe TestFlight n'est pas automatisée. En `prod`, la CI attend que **ce build et cette version** soient traités, crée ou retrouve la version App Store, affecte le build, renseigne les notes de version de `mobile/app-store-release-notes.json`, choisit la publication automatique après approbation et soumet la version à l'App Review. Il n'est pas nécessaire de se connecter à App Store Connect à chaque sortie si la fiche est déjà complète.
4. L'IPA est conservée comme artefact de la CI et jointe à la release GitHub.

La release iOS met à jour la fiche App Store existante (Apple ID `1320016064`, Bundle ID `com.symalgo-tech.actograph`). Le projet Xcode, le profil de provisioning et la soumission API utilisent cet identifiant iOS. Android conserve `com.actograph.mobile` dans Gradle et dans la configuration Capacitor partagée. Les tags `mobile`, `android` et `ios` incrémentent la même version mobile.

Avant la soumission à l'App Review, la fiche App Store doit avoir des captures d'écran pour les tailles d'appareils actuellement exigées, un questionnaire d'âge complet, des réponses de confidentialité publiées et une déclaration de chiffrement pour le build. Apple peut exiger de nouveaux formats ou de nouvelles réponses même si une ancienne version est déjà en ligne. En cas de refus, le script de soumission affiche les erreurs détaillées renvoyées par Apple. Une fois la fiche corrigée, il peut reprendre la même version et le même build sans réimporter l'IPA.

Pour reprendre une version déjà téléversée après correction de la fiche, lancer le workflow manuel `ios-submit.yml` avec son numéro de version, par exemple `gh workflow run ios-submit.yml -f version=1.3.4`. Il recherche le build Apple correspondant, réutilise le brouillon de revue existant et soumet la version avec publication automatique après approbation. Ne pas créer un nouveau tag pour cette reprise : Apple refuse un second téléversement avec le même numéro de build.

La déclaration de chiffrement est dans `Info.plist` : `ITSAppUsesNonExemptEncryption` vaut `false`, selon la réponse donnée à Apple pour la 1.3.7 (aucun algorithme de chiffrement à déclarer). La revoir si l'application se met à chiffrer des données, par exemple en activant le chiffrement de la base SQLite.

Avant le premier tag iOS de production, installer la version App Store `1.3.1` sur un appareil avec des données réelles, puis installer le nouveau build via TestFlight et vérifier que ces données restent accessibles. Le Bundle ID identique conserve le conteneur de l'app, mais ne valide pas à lui seul la migration de la base SQLite ou des préférences de l'ancienne version.

Retrouver l'App ID explicite existant `com.symalgo-tech.actograph` dans Apple Developer, puis vérifier qu'un certificat **Apple Distribution** avec sa clé privée et un profil **App Store** valide sont disponibles pour cet App ID. Ajouter les secrets suivants dans les environnements GitHub `deploy` et `preprod` (les mêmes valeurs peuvent servir aux deux) :

Configuration actuelle : équipe Apple `JZ2M998YMV`, profil `ActoGraph App Store CI`, certificat et profil valides jusqu'au 29 septembre 2027. Leurs fichiers privés sont conservés hors du dépôt, dans le dossier `ios-signing` du workspace parent.

| Secret | Rôle |
|--------|------|
| `IOS_TEAM_ID` | Team ID Apple Developer |
| `IOS_CERTIFICATE_BASE64` | certificat de distribution `.p12` encodé en Base64 |
| `IOS_CERTIFICATE_PASSWORD` | mot de passe du `.p12` |
| `IOS_PROVISIONING_PROFILE_BASE64` | profil App Store `.mobileprovision` encodé en Base64 |
| `IOS_PROVISIONING_PROFILE_NAME` | nom exact du profil dans Apple Developer |
| `APP_STORE_CONNECT_API_KEY_ID` | identifiant de la clé API App Store Connect |
| `APP_STORE_CONNECT_API_ISSUER_ID` | issuer ID de cette clé |
| `APP_STORE_CONNECT_API_KEY_BASE64` | contenu du fichier `AuthKey_*.p8` encodé en Base64 |

La clé API d'équipe doit pouvoir téléverser les builds **et soumettre les versions à l'App Review** (rôle App Manager). Une clé d'équipe a accès à toutes les apps du compte selon son rôle ; elle ne peut pas être limitée à ActoGraph. Le numéro de build iOS doit être inédit pour cette version dans App Store Connect. Les secrets ne sont jamais versionnés.

Avant le premier tag iOS, vérifier la fiche iOS existante dans App Store Connect : contrats, informations de confidentialité, classement par âge, captures, disponibilité, détails nécessaires à l'examen et conformité du chiffrement. Au moins une localisation de la version doit être présente. La CI met à jour « Nouveautés » pour chaque localisation : ajouter toute nouvelle langue à `mobile/app-store-release-notes.json`, puis adapter les textes avant chaque tag `prod-ios` ou `prod-mobile`. `scripts/publish.sh` inclut les notes modifiées dans le commit du tag iOS de production. Si Apple signale une information manquante ou rejette la version, la CI échoue avec l'erreur API et une intervention dans App Store Connect peut être nécessaire. L'approbation humaine d'Apple reste obligatoire ; avec `AFTER_APPROVAL`, la mise en ligne se fait ensuite automatiquement selon la disponibilité configurée. Un nouveau tag `prod-ios` reconstruit et retéléverse une nouvelle version ; il ne promeut pas le build TestFlight précédent.

Le premier `pod install` sur macOS génère `mobile/src-capacitor/ios/App/Podfile.lock`. Versionner ce fichier après un build local validé pour figer les dépendances natives avant la release CI.

`desktop-mobile` n'est possible que si `front`, `api` et `mobile` sont déjà au même numéro. Le script les incrémente alors ensemble.

<a id="version-web-étudiante"></a>

## Version web

[ActoGraph en local](web.md) utilise le service de comptes simulé. **Ne pas publier cette configuration locale.** La [livraison web](../.github/workflows/web-deploy.yml) requiert un tag explicite, des [contrôles courts](web.md#tests-reproductibles) et un environnement dédié. Les tests de routage s’exécutent avec `node --test scripts/release-tag.test.cjs`, `bash e2e/web/deploy-config.sh` et `bash e2e/web/deploy-gate.sh`, sans créer de tag.

Déployer d’abord l’API du site avec `GET /licenses/web-access`. Avant ouverture, tester la [connexion](authentification.md#version-web) avec un compte sans licence et un bénéficiaire actif. Vérifier le mode affiché, le rappel sur Internet et le stockage serveur. Si la route est indisponible, les comptes restent en accès étudiant avec un avertissement.

### Préparer chaque canal

1. Ouvrir l’[accès de GitHub au serveur](#accès-de-github-au-serveur). Laisser la variable `WEB_DEPLOY_ENABLED` désactivée jusqu’à validation de l’environnement. Seule la valeur `true` permet le déploiement.
2. Préparer sur l’hôte Linux un compte dédié par environnement, Compose v2, Docker BuildKit, curl, flock, Python 3, OpenSSL et GnuPG. Sous `~/actograph-web/test` ou `~/actograph-web/prod`, placer `server.env` en mode 600 dans un dossier privé. Partir de [server.env.prod.example](../docker/web/server.env.prod.example) pour la production, déjà rempli hors secrets, ou de [server.env.example](../docker/web/server.env.example), qui décrit chaque variable. Le shell charge ce fichier de confiance. Entourer les textes et secrets de guillemets adaptés. Garder les secrets en dehors du dépôt et des images.
3. Attribuer une origine HTTPS et deux ports locaux libres distincts à chaque environnement. La production exige `https://v3.actograph.io`. Le test exige une autre origine. Si les deux environnements sont déployés, préparer deux jeux de comptes, des secrets JWT indépendants générés aléatoirement (32 caractères minimum), deux bases, des destinations de sauvegarde distinctes et un hébergement adapté. Renseigner les URL du site, le quota, les durées, les deux textes d’information et le contact. Valider les mentions avec le responsable de traitement. La purge des comptes inactifs est éteinte en local. La livraison serveur exige une valeur explicite de `WEB_INACTIVE_ACCOUNT_RETENTION_DAYS` : `0` pour ne jamais supprimer de compte automatiquement (réglage de production), ou un nombre de jours.
4. Le navigateur doit pouvoir joindre `SITE_API_URL` et le serveur métier doit pouvoir vérifier l’identité auprès du même service via `ACTOGRAPH_SITE_API_URL`. Faire autoriser l’origine de la SPA dans les règles CORS du site. Vérifier la connexion simultanée d’une classe derrière la même IP sur ce site. Sans cette autorisation, le navigateur refuse toute connexion. Le site doit aussi accepter plus de 10 connexions par quart d’heure depuis une même adresse, sinon le onzième élève est refusé. Les plafonds du site sont indépendants des [limites de l’application](../api/src/web-http.ts). Ne jamais brancher la configuration locale sur des comptes clients.
5. Monter la destination hors hôte dans `WEB_BACKUP_DEST` et y placer le témoin `.actograph-backups` uniquement sur le volume distant. Vérifier la disponibilité, les droits et la prise en charge des liens physiques. Importer la clé publique de chiffrement, renseigner son empreinte complète dans `WEB_BACKUP_RECIPIENT`. Garder la clé privée de récupération sur un autre système. Le témoin seul ne garantit pas la disponibilité d’une copie distante.
6. Préparer les [deux secrets PostgreSQL et le volume par canal](web-postgres-ops.md). Pour une instance PostgreSQL 16, [restaurer sur un nouveau volume](web-postgres-ops.md#passer-de-postgresql-16-à-18). Pour une ancienne base web SQLite, effectuer la [reprise contrôlée](migration-donnees-web.md) avant de démarrer la nouvelle API. L’initialisation automatique des exemples remplirait la base cible.

### Accès de GitHub au serveur

Un tag web poussé installe la version sans autre geste, après les contrôles courts. GitHub n’envoie pas de code : il transmet le tag et le commit à [deploy-gate.sh](../scripts/web/deploy-gate.sh), seule commande que sa clé SSH peut lancer. Le serveur lit lui-même le dépôt public, puis vérifie que le tag porte la cible web, désigne ce commit, se trouve sur `main` et dépasse la version en place. Il lance ensuite `deploy-server.sh`, qui sauvegarde la base avant tout changement. Une clé volée ne donne donc ni terminal, ni fichier, ni donnée, ni version arbitraire.

Le journal GitHub est public et ne reçoit que les étapes. Le détail reste sur le serveur, dans `~/actograph-web/<canal>/deploy-logs`. Une coupure de connexion n’interrompt pas une installation commencée : relancer le job, qui répondra « Already installed » si elle a abouti.

Mise en place, une fois par canal :

1. Copier `scripts/web/deploy-gate.sh` dans `~/actograph-web/bin/` (dossier et fichier en 700). Une livraison ne remplace jamais cette copie : après une modification du script, la relire et la remplacer à la main.
2. Créer une clé ed25519 réservée à cet usage, puis ajouter à `~/.ssh/authorized_keys` une seule ligne : `restrict,command="/home/<compte>/actograph-web/bin/deploy-gate.sh prod" ssh-ed25519 …`.
3. Créer l’environnement GitHub `web-prod` (ou `web-test`), limité aux tags `v*web*` et `web-v*-prod` (ou `web-v*-test`), sans aucune branche. Y définir les secrets `WEB_SSH_DEST` (utilisateur et hôte), `WEB_SSH_PORT`, `WEB_SSH_KEY` et `WEB_KNOWN_HOSTS` après vérification de l’empreinte du serveur. Ne pas les définir au niveau du dépôt.
4. Vérifier avec la clé que `check` répond `Ready` et que toute autre commande est refusée, puis passer `WEB_DEPLOY_ENABLED` à `true`.

Pour suspendre les installations, passer `WEB_DEPLOY_ENABLED` à `false` ou retirer la ligne de `authorized_keys`. La première installation d’un canal et le retour à une version antérieure se font à la main : depuis le dossier de l’ancienne version dans `releases`, lancer `bash scripts/web/deploy-server.sh` avec son tag. Vérifier d’abord que ses migrations restent compatibles avec la base ; sinon, [restaurer la sauvegarde](web-postgres-ops.md) prise avant la mise à jour.

### Routage et bascule

Le [Compose serveur](../docker/web/docker-compose.yml) construit les deux images depuis la racine du dépôt. L’image PostgreSQL est construite depuis `docker/web/`. Le projet est `actograph-web-test` ou `actograph-web-prod`. Le conteneur frontal sert la SPA et sait aussi relayer `/api/` pour les tests. L’API NestJS écoute sur 3236 dans le conteneur. PostgreSQL 18 utilise le volume dédié au canal, sans port publié. La limitation de débit en mémoire et le lancement des migrations supposent une seule instance NestJS. Les deux ports publiés sont limités à `127.0.0.1`. Ne pas répliquer le service API.

Le vhost complet de production, avec la redirection de http, les certificats et les journaux, est dans [apache-v3.conf.example](../docker/web/apache-v3.conf.example). [install-public-address.sh](../scripts/web/install-public-address.sh), lancé une fois en root, obtient le certificat, pose ce vhost et autorise les services de l’utilisateur sans session ; il remet la configuration précédente si Apache la refuse. Extrait du routage, à intégrer à la configuration TLS avec les ports retenus. Activer les modules proxy HTTP et headers. Garder `/api/` avant `/`. Retirer les en-têtes de provenance fournis par le client et laisser Apache ajouter l’adresse de son pair. NestJS fait confiance à un seul mandataire. Accepter 26 Mio sur le proxy (`LimitRequestBody 27262976`) : l’import de projet est limité à 25 Mio sur le web. Les autres requêtes métier restent limitées à 25 Mio dans l’API.

```apache
ServerName v3.actograph.io
ProxyRequests Off
ProxyPreserveHost On
RequestHeader unset X-Forwarded-For
RequestHeader set X-Forwarded-Proto "https"
# Serveur MCP uniquement : découverte à la racine, relayée sans réécriture.
ProxyPass        /.well-known/oauth-protected-resource http://127.0.0.1:13236/.well-known/oauth-protected-resource
ProxyPass        /.well-known/oauth-authorization-server http://127.0.0.1:13236/.well-known/oauth-authorization-server
ProxyPass        /api/ http://127.0.0.1:13236/
ProxyPassReverse /api/ http://127.0.0.1:13236/
ProxyPass        / http://127.0.0.1:18481/
ProxyPassReverse / http://127.0.0.1:18481/
```

#### Ouvrir l’accès distant des applications d’IA (MCP)

Sans `MCP_PUBLIC_URL`, cette porte n’existe pas : ses routes répondent 404, sauf `GET /mcp-admin/settings`, vide (204), qui dit à l’interface de masquer la section. Ouvrir la porte ne donne accès à aucun compte : la fonction est allumée d’avance, mais chaque application doit être acceptée par l’utilisateur sur l’écran d’accord, après une connexion récente. Il peut aussi tout éteindre.

| Variable de `server.env` | Valeur |
| --- | --- |
| `MCP_PUBLIC_URL` | Vide, ou exactement `WEB_ORIGIN` suivi de `/api` |
| `MCP_WEB_CLIENTS` | `open` (défaut) : toute application MCP conforme. `known` : seulement celles que le serveur reconnaît. Le passage à `known` coupe aussi les accès existants des autres |
| `MCP_ENTITLEMENT` | `all` (défaut) : tous les comptes, avec la mention « Accès étudiant » sur les graphes et les statistiques sans licence professionnelle. `professional` : licence professionnelle requise |
| `MCP_WEB_MAX_IDLE_DAYS` | De 1 à 30, 7 par défaut. Délai sans connexion à ActoGraph après lequel l’accès est suspendu |
| `MCP_MAX_READINGS_PER_CHRONICLE` | De 100 à 999999, 20000 par défaut avec le Compose serveur. Relevés qu’une IA peut laisser dans une chronique. Une chronique plus grande, saisie à la main, reste lisible |

L’API est un processus unique et partagé. Chaque compte y exécute donc un seul appel d’outil à la fois, avec cinq autres en attente pendant dix secondes au plus, et dispose par minute de 240 demandes et de 400 000 relevés lus. Au-delà, l’application d’IA reçoit une réponse 429 avec `Retry-After` et l’invitation à réessayer.

Relayer les deux adresses `/.well-known/` comme dans l’exemple ci-dessus. Les journaux d’accès du proxy ne doivent pas contenir l’en-tête `Authorization`. Changer `JWT_SECRET` oblige les applications enregistrées dynamiquement à s’enregistrer de nouveau à leur prochaine demande d’accord.

Les adresses `/api/mcp-files/…` sont des liens de téléchargement sans connexion : l’adresse contient le secret. Aucun journal ne doit la garder, ni celui des accès ni celui des erreurs. Le nginx du conteneur frontal le fait déjà, mais en production Apache relaie `/api/` directement. **Ajouter donc au vhost, avant d’ouvrir la porte** (module `setenvif`), et adapter la ligne `CustomLog` existante au lieu d’en ajouter une seconde :

```apache
SetEnvIfNoCase Request_URI "mcp-files" sans_journal
CustomLog ${APACHE_LOG_DIR}/v3-access.log combined env=!sans_journal
<LocationMatch "(?i)^/api/mcp-files/">
  LogLevel emerg
</LocationMatch>
```

Vérifier qu’aucun `CustomLog` global, ni un éventuel relais placé devant Apache, n’enregistre ces adresses : après un téléchargement, `grep -r mcp-files /var/log/apache2/` ne doit rien trouver.

Avant puis après la livraison, contrôler le tout depuis l’extérieur avec [check-public.sh](../scripts/web/check-public.sh). Il ne se connecte à aucun compte et ne modifie rien :

```bash
bash scripts/web/check-public.sh --before   # site et certificat, avant la mise en ligne
bash scripts/web/check-public.sh            # tout, une fois en ligne
```

Pour l’accès des applications d’IA seul :

```bash
curl -fsS https://v3.actograph.io/.well-known/oauth-protected-resource/api/mcp
curl -fsS https://v3.actograph.io/.well-known/oauth-authorization-server/api
curl -si -X POST https://v3.actograph.io/api/mcp | grep -i '^HTTP\|^www-authenticate'
```

Les deux premières renvoient un document JSON, la dernière un refus 401 avec l’en-tête `WWW-Authenticate`. Ajouter ensuite l’adresse `https://v3.actograph.io/api/mcp` dans une application d’IA réelle et terminer l’accord avec un compte d’essai.

Les graphiques des statistiques portent un filigrane amCharts tant que `AMCHART5_LICENCE_KEY` est vide dans `server.env`. La clé est inscrite dans la page servie au navigateur, donc visible.

Le numéro affiché dans l’application web est celui du tag déployé (`WEB_VERSION`, transmis au build par `ACTOGRAPH_APP_VERSION`), et l’historique embarqué est celui du dossier `changelog/` de la révision.

Depuis une révision préparée sur l’hôte, `bash scripts/web/deploy-server.sh web-v1.2.3-test config` vérifie la configuration de test sans démarrer de service. Autoriser la toute première création d’une base vide par le fichier `allow-first-start` dans le dossier du canal. Le retirer après cette opération. Protéger la révision avant d’autoriser le tag. Le [script serveur](../scripts/web/deploy-server.sh) prend un verrou, construit les images, sauvegarde la base existante, met à jour l’API puis le frontal, contrôle la racine et `/api/security/say-hi`, puis consigne `current` et `current-tag`. Un échec après le remplacement d’un conteneur exige un diagnostic humain. Le lien seul ne prouve pas quelle version tourne.

Une installation réussie se termine par [un nettoyage](../scripts/web/clean-images.sh). Il garde les images API et frontales de la version en service et de la précédente, consignée dans `previous-tag`, et supprime les plus anciennes du même canal. Il ramène aussi le cache de construction Docker à 10 Go au plus. Ce cache est commun à tous les projets de l’hôte : y perdre une entrée ralentit seulement une construction suivante. Les images des autres services, l’image PostgreSQL, les conteneurs et les volumes ne sont pas concernés. Sans version précédente connue, rien n’est supprimé. Un nettoyage incomplet est signalé dans le journal d’installation sans la faire échouer. Revenir à une version plus ancienne que la précédente demande de la reconstruire depuis son dossier dans `releases`.

Contrôler le certificat et la réponse depuis l’extérieur, puis se connecter, créer, exporter et supprimer une chronique synthétique. Redémarrer et vérifier la persistance. Vérifier le routage de l’API et les caches. Les chemins SPA utilisent le hash. La politique de sécurité du contenu autorise actuellement `unsafe-eval` pour les bibliothèques de traduction et de rendu. Réévaluer cette contrainte avant ouverture au public.

### Sauvegarde hebdomadaire et récupération

Installer [le service](../docker/web/actograph-backup@.service) et [le timer](../docker/web/actograph-backup@.timer) sous `~/.config/systemd/user/` du compte de service. Maintenir le gestionnaire utilisateur actif hors session. Après `systemctl --user daemon-reload`, activer `actograph-backup@test.timer` ou `actograph-backup@prod.timer` avec `systemctl --user enable --now`. Déclencher une première fois le service, lire son journal et mettre en place une alerte en cas d’échec ou d’absence de copie récente. Aucun timer n’est installé par la CI. Le timer sauvegarde chaque dimanche à 03 h 15 UTC, en plus de la copie faite avant chaque mise à jour : une panne peut donc faire perdre jusqu’à sept jours de données.

La [sauvegarde PostgreSQL](../scripts/web/backup-postgres.sh) chiffre le flux de `pg_dump` avant écriture sur le volume externe. La [rotation](../scripts/web/rotate.py) conserve toutes les copies des dernières 24 heures puis le point le plus récent de chacun des 14 derniers jours et de chacune des 8 dernières semaines sauvegardées. Aucune copie ne dépasse donc deux mois tant que les sauvegardes tournent, comme l’annonce le texte de confidentialité. Garder une copie hors de l’hôte, avec la même durée.

En cas d’incident, suspendre les écritures et le timer, conserver le volume en échec et les journaux. Suivre la [procédure de restauration sur un volume neuf](web-postgres-ops.md#sauvegarder-et-restaurer-postgresql). Contrôler les données, vérifier l’absence de sessions restaurées et réappliquer les suppressions postérieures avant réouverture. Si le schéma a changé, vérifier la compatibilité du binaire avec celui-ci. Refaire cet exercice régulièrement.

Le [test de restauration local](../e2e/web/backup.sh) utilise un trousseau temporaire et un volume de récupération jetable. Il ne valide ni le stockage distant ni le planificateur de l’hébergeur.

## Ancien montage Docker

L’ancienne procédure de déploiement manuel a été retirée de la référence courante car elle ne correspond plus aux chemins et dépendances du monorepo. La version d’origine est consultable dans [l’historique à la révision 591a573](https://github.com/Syllll/actograph-v3/blob/591a573/docs/deployment.md#déploiement-manuel).

| Élément | Comportement vérifiable aujourd’hui |
|---|---|
| Orchestration | [compose.sh](../compose.sh) passe par [compose-all.sh](../scripts/compose-all.sh) puis les scripts [API](../api/docker/compose.sh) et [front](../front/docker/compose.sh). Chaque script lit son propre fichier `.env` dans le sous-projet. `COMPOSE_MODE=production` sélectionne les fichiers Compose sans suffixe `.dev`. |
| Services | [API et PostgreSQL](../api/docker/docker-compose.yml) définissent `actograph-v3-api` et `actograph-v3-api-db`. Le [frontend](../front/docker/docker-compose.yml) définit `actograph-v3-front`. Vérifier explicitement les noms DNS, les ports internes, les volumes et l’origine autorisée avant un essai isolé. |
| Images | Les contextes de construction se limitent respectivement à `api/` et `front/`. Les [Dockerfiles API](../api/docker/Dockerfile) et [front](../front/docker/Dockerfile) ne préparent pas les dépendances locales `file:../packages/…`. Le premier utilise encore Node 16. Ces images doivent être adaptées et reconstruites depuis un clone propre avant de servir de base à un déploiement. |
| Disponibilité | [GET /security/say-hi](../api/src/core/security/controllers/security.controller.ts) renvoie `hi`. Cette réponse ne valide ni une connexion utilisateur, ni l’intégrité des données, ni le cloisonnement entre comptes. |
| Données | [TypeORM](../api/config/typeorm.config.ts) applique les migrations au démarrage. Sur PostgreSQL, vérifier la compatibilité des migrations dans une instance jetable et tester la restauration d’une sauvegarde avant une évolution de schéma. Revenir au binaire précédent ne restaure pas la base. |

Le site actograph.io et son serveur de licences ont leur propre dépôt et leur propre procédure de publication. Les tags décrits ici concernent exclusivement les applications du présent dépôt.
