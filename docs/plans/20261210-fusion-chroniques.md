# Corriger la fusion des chroniques

## Diagnostic

Sur la version bureau 3.1.2, la route `POST /observations/merge` renvoie un HTTP 409 avec deux protocoles identiques dans chacun des cas suivants.

- Deux catégories distinctes contiennent un observable de même nom. L'import de protocole peut conserver ces homonymes. La fusion recrée chaque observable comme lors d'une saisie manuelle et échoue au second.
- Deux catégories ont le même nom et contiennent des observables distincts. La fusion prend deux fois la première catégorie correspondante, puis tente de créer un observable en double.

La reproduction utilise Nest et SQLite en mémoire. Un protocole témoin aux noms uniques donne un HTTP 201. Après un 409, une troisième chronique existe avec un protocole partiel et aucun relevé. Les fichiers à l'origine du signalement ne sont pas disponibles.

## Plan retenu après revue

1. **Rapprochement des protocoles.** Conserver la structure, les occurrences, les noms et les préférences lorsque les deux chroniques utilisent le même protocole, y compris si leurs identifiants locaux diffèrent. Pour les protocoles différents, réunir les éléments compatibles et remapper les références graphiques vers les catégories de destination. Les relevés désignent les observables par leur nom. Quand le rapprochement introduirait une ambiguïté, retourner le nom et les catégories concernées.
2. **Écriture de la fusion.** Préparer le protocole et les relevés, puis enregistrer la chronique, son protocole, son graphe et ses relevés dans une seule transaction. Conserver les règles de tri et de correction temporelle existantes. Vérifier qu'un échec tardif laisse les deux sources intactes et qu'une nouvelle tentative peut aboutir.
3. **Interface.** Garder les sélections et le nom saisi en cas d'échec. Expliquer le conflit dans la langue de l'interface et identifier les éléments que la personne peut vérifier dans ses protocoles.
4. **Recette et livraison.** Rejouer les fusions reproduites et le témoin. Vérifier les relevés et les liens graphiques après relecture de la base, ainsi que l'absence de chronique partielle après un refus. Exécuter les suites API et interface, publier le correctif bureau et vérifier les installeurs et manifestes de mise à jour avant la réponse au signalement.

La revue d'ingénierie logicielle a identifié l'écriture partielle. La revue d'interface a identifié le message Axios qui masquait le motif du refus. La revue de développement senior a vérifié la correspondance par nom utilisée par les relevés et la nécessité de préserver les homonymes des protocoles importés.
