export default {
  title: 'Assistants IA',
  intro:
    'ActoGraph ne contient pas d’IA. Si vous utilisez déjà un assistant comme Claude, vous pouvez le relier à ActoGraph et lui demander un coup de main, avec vos mots. Par exemple :',
  examples: {
    tidy: 'remettre au propre des relevés saisis à la volée ;',
    protocol: 'construire avec vous un protocole d’observation, à partir de vos hypothèses ;',
    results: 'sortir des statistiques ou un graphe.',
  },
  control:
    'Vous gardez la main : rien ne se fait sans votre accord de départ, ses changements récents s’annulent, et vous coupez l’accès quand vous voulez.',
  enable: 'Autoriser mon assistant IA',
  undo: 'Annuler',
  retry: 'Réessayer',
  copy: 'Copier',
  copied: 'Copié.',
  copyFailed: 'Copie impossible. Sélectionnez le texte et copiez-le.',
  loadFailed: 'Impossible de lire ces réglages.',
  saveFailed: 'Le réglage n’a pas pu être modifié. Réessayez.',
  notEntitled: 'Cette fonction demande une licence professionnelle.',
  statusUnknown:
    'Cette fonction demande une licence professionnelle, et la vôtre n’a pas pu être vérifiée. Déconnectez-vous, reconnectez-vous, puis revenez ici.',
  turnOff: 'Couper l’accès',
  studentNotice:
    'En accès étudiant, les graphes produits par votre assistant portent la mention « Accès étudiant » et les statistiques le signalent. Une licence professionnelle supprime ces mentions.',
  warning: {
    title: 'Autoriser votre assistant IA ?',
    access:
      'Votre assistant IA pourra lire, créer, modifier et supprimer vos chroniques sans vous demander à chaque fois.',
    confirmations:
      'Il a pour consigne de demander votre accord avant de supprimer une chronique, de la vider ou de revenir sur vos propres changements. Vous répondez dans une fenêtre de confirmation ou, selon l’application, dans la conversation : l’assistant transmet alors votre réponse.',
    sharing: 'Ce qu’il lit dans vos chroniques est transmis à son fournisseur.',
    undo: 'Pendant 30 jours, vous pouvez annuler depuis cet écran les 30 derniers changements de chaque chronique et toutes les grosses suppressions.',
    off: 'Vous pouvez couper cet accès à tout moment.',
    accept: 'J’ai compris, autoriser',
    cancel: 'Ne pas autoriser',
  },
  disable: {
    title: 'Couper l’accès de l’IA ?',
    messageDesktop: 'L’accès est coupé immédiatement et la clé est supprimée.',
    messageWeb: 'L’accès est coupé immédiatement et toutes les applications connectées sont déconnectées.',
    confirm: 'Couper l’accès',
    cancel: 'Garder l’accès',
  },
  signInAgain: {
    title: 'Pour votre sécurité, reconnectez-vous',
    message:
      'Votre connexion date de plus de 15 minutes. Reconnectez-vous : vous reviendrez à ces réglages.',
    action: 'Se reconnecter',
    unsaved:
      'Des relevés ne sont pas encore enregistrés. Vérifiez votre connexion internet, puis réessayez.',
  },
  connect: {
    title: 'Une application demande l’accès à vos chroniques ActoGraph',
    loading: 'Lecture de la demande…',
    loadFailed: 'La demande n’a pas pu être lue. Vérifiez votre connexion internet, puis réessayez.',
    destination: 'L’accès serait donné à',
    local: 'une application installée sur cet appareil',
    international:
      'Adresse internationalisée : elle peut imiter celle d’un site connu.',
    details: 'Voir l’adresse complète',
    metadata: 'Fiche d’identité de l’application',
    recognized: 'reconnue par ActoGraph',
    claims: 'Elle se présente comme « {name} ».',
    unrecognized:
      'Application non reconnue par ActoGraph : n’acceptez que si vous venez vous-même de lancer cette connexion.',
    account: 'Votre compte ActoGraph',
    switchAccount: 'Ce n’est pas vous ? Changer de compte',
    meaning: {
      title: 'Si vous autorisez',
      access:
        'L’application pourra lire, créer, modifier et supprimer vos chroniques sans vous demander à chaque fois.',
      sharing: 'Ce qu’elle lit dans vos chroniques est transmis à son fournisseur.',
      confirmations:
        'Elle a pour consigne de demander votre accord avant de supprimer une chronique, de la vider ou de revenir sur vos propres changements : dans une fenêtre de confirmation, ou dans la conversation.',
      undo: 'Pendant 30 jours, vous pourrez annuler les 30 derniers changements de chaque chronique et toutes les grosses suppressions, dans Préférences › Assistants IA.',
      cut: 'Vous pourrez couper l’accès à tout moment au même endroit.',
    },
    onlyIf:
      'N’acceptez que si vous avez lancé vous-même cette connexion, à l’instant, depuis votre application d’IA.',
    validMinutes: 'Demande valable encore {count} min.',
    validSoon: 'Demande valable encore moins d’une minute.',
    deny: 'Refuser',
    approve: 'Autoriser',
    decisionFailed: 'Votre réponse n’a pas pu être envoyée. Réessayez.',
    approved: 'Accès autorisé',
    denied: 'Accès refusé',
    goBack: 'Vous pouvez revenir à votre application d’IA et fermer cet onglet.',
    invalidTitle: 'Cette demande n’est plus valable',
    invalid: 'Recommencez la connexion depuis votre application d’IA.',
    disabled:
      'L’accès des assistants IA est désactivé pour ce compte. Si vous avez lancé vous-même cette connexion, activez-le dans Préférences › Assistants IA, puis recommencez depuis votre application d’IA.',
    loginTooOld:
      'Votre connexion date de plus de 15 minutes. Vous reviendrez à cette demande juste après.',
    openApp: 'Ouvrir ActoGraph',
    signInNotice:
      'Connectez-vous pour répondre à la demande de votre application d’IA. Se connecter ici ferme votre session ActoGraph sur vos autres appareils.',
  },
  connections: {
    title: 'Applications connectées',
    empty:
      'Aucune pour le moment. Pour relier la vôtre, copiez l’adresse ci-dessous dans ses réglages : elle vous demandera ensuite votre accord.',
    loadFailed: 'La liste n’a pas pu être lue.',
    address: 'Adresse à donner à votre application d’IA',
    new: 'Nouvelle connexion',
    local: 'Application installée sur l’un de vos appareils',
    recognized: 'reconnue par ActoGraph',
    claims: 'Se présente comme « {name} »',
    unrecognized: 'Non reconnue par ActoGraph',
    createdAt: 'Connectée le {date}',
    lastUsedAt: 'Dernière utilisation le {date}',
    neverUsed: 'Pas encore utilisée',
    expiresAt: 'Accès valable jusqu’au {date}',
    cut: 'Couper l’accès',
    cutLabel: 'Couper l’accès : {where}',
    cutTitle: 'Couper cet accès ?',
    cutMessage: '{where} : cette application n’aura plus accès à vos chroniques.',
    cutDone: 'Accès coupé.',
    cutFailed: 'L’accès n’a pas pu être coupé. Réessayez.',
  },
  desktop: {
    listening: 'Prêt. Ouvrez ActoGraph avant ou après votre assistant IA ; il doit rester ouvert pendant le travail.',
    stopped: 'L’accès est activé, mais ActoGraph n’écoute pas encore. Actualisez dans un instant.',
    errors: {
      'listen-failed':
        'ActoGraph n’a pas pu ouvrir l’accès local. Un antivirus ou un pare-feu le bloque peut-être.',
      'endpoint-file-failed':
        'ActoGraph n’a pas pu écrire le fichier qui permet à votre IA de le trouver. Vérifiez l’espace disque.',
      internal: 'L’accès n’a pas pu démarrer. Redémarrez ActoGraph.',
    },
    refresh: 'Actualiser l’état',
    noKey: 'Il reste à relier votre assistant : créez une clé, puis collez dans ses réglages le texte préparé par ActoGraph.',
    keyCreated: 'Clé créée le {date}.',
    keyUsed: 'Dernière utilisation le {date}.',
    keyUnused: 'Pas encore utilisée.',
    createKey: 'Créer la clé',
    newKey: 'Nouvelle clé',
    newKeyTitle: 'Créer une nouvelle clé ?',
    newKeyMessage:
      'La clé actuelle cessera de fonctionner. Il faudra coller la nouvelle configuration dans votre assistant.',
    keyFailed: 'La clé n’a pas pu être créée. Réessayez.',
    keyLabel: 'Votre clé',
    keyOnce:
      'Vos blocs de configuration ci-dessous contiennent déjà la clé. Copiez un bloc maintenant : la clé ne sera plus affichée.',
    keyPlaceholder: 'COLLEZ_VOTRE_CLE_ICI',
    configTitle: 'Texte à coller dans votre assistant',
    configWithoutKey:
      'Ce bloc est incomplet : la clé n’est plus affichée. Une nouvelle clé remplace l’ancienne : recopiez ensuite le bloc dans chaque assistant déjà configuré.',
    newKeyForConfig: 'Créer une nouvelle clé pour obtenir un bloc complet',
    configFailed: 'ActoGraph n’a pas pu préparer la configuration.',
    copyCommand: 'Copier la valeur de « command »',
    windowsUpdate:
      'Assistant relié avant la version 3.9.2 : chaque mise à jour d’ActoGraph le coupe. Quittez-le alors complètement (clic droit sur son icône près de l’horloge, puis « Quitter ») et relancez-le. Pour ne plus être coupé, remplacez une fois, dans ses réglages, la valeur du champ « command » par celle ci-dessous, guillemets compris. Gardez votre clé, puis relancez-le de la même façon.',
    moved: 'Si vous déplacez ActoGraph, recopiez le bloc de configuration.',
    issues: {
      translocated:
        'macOS lance ActoGraph depuis un emplacement provisoire. Fermez ActoGraph, déplacez-le dans le dossier Applications, rouvrez-le, puis revenez ici.',
      extracted:
        'FUSE manque sur ce système : certains assistants ne pourront pas lancer ActoGraph. Installez-le (paquet « libfuse2 »), rouvrez ActoGraph, puis copiez le bloc.',
    },
    shells: {
      posix: 'Terminal',
      powershell: 'PowerShell',
      cmd: 'Invite de commandes (cmd)',
    },
    client: 'Votre assistant',
    anyClient:
      'Toute application MCP installée sur cet ordinateur et capable de lancer une commande : Claude Desktop, Claude Code, Cursor, VS Code… Si la vôtre n’est pas dans la liste, choisissez « Autre application ».',
    otherClient: 'Autre application',
    fields: {
      command: 'Commande',
      argument: 'Argument',
      variable: 'Variable d’environnement {name}',
    },
    hints: {
      'claude-desktop':
        'Dans Claude Desktop : Paramètres, Développeur, Modifier la configuration. Collez ce texte, puis redémarrez Claude.',
      'claude-code': 'Collez la commande dans votre terminal.',
      cursor: 'Collez ce texte dans le fichier .cursor/mcp.json de votre dossier personnel.',
      vscode:
        'Dans VS Code, lancez la commande « MCP: Open User Configuration », puis collez ce texte.',
      other: 'Recopiez ces valeurs dans les réglages MCP de votre application (serveur local, « stdio »).',
    },
    merge: 'Si le fichier contient déjà d’autres serveurs, ajoutez seulement l’entrée {name}.',
  },
  history: {
    title: 'Derniers changements de votre assistant',
    refresh: 'Actualiser',
    loadFailed: 'La liste n’a pas pu être lue.',
    project: {
      create: 'Projet créé',
      modify: 'Projet modifié',
      delete: 'Projet supprimé',
      undo: 'Changement du projet annulé',
    },
    projectLater: 'Pour annuler ce changement, annulez d’abord les plus récents de ce projet.',
    removeProject: 'Supprimer le projet',
    restoreProject: 'Restaurer le projet',
    restoreProjectLabel: 'Restaurer le projet {name}',
    restoredProject: 'Projet restauré.',
    PROJECT_CONFIRM: 'Revenir à la version précédente du projet ? Les modifications faites depuis, y compris à la main, seront annulées. Les chroniques seront conservées.',
    PROJECT_REMOVE: 'Supprimer ce projet avec ses critères et ses rapprochements ? Les modifications faites depuis, y compris à la main, seront annulées. Les chroniques seront conservées.',
    deletedChronicle: 'Chronique qui n’existe plus',
    status: { undone: 'Annulé' },
    kinds: {
      create: 'Création',
      modify: 'Modification',
      delete: 'Mise à la corbeille',
      undo: 'Annulation',
    },
    tools: {
      actograph_guide: 'Guide consulté',
      list_chronicles: 'Chroniques listées',
      get_chronicle: 'Chronique consultée',
      get_readings: 'Relevés consultés',
      get_statistics: 'Statistiques consultées',
      render_graph: 'Graphe créé',
      export_chronicle: 'Chronique exportée',
      history: 'Historique consulté',
      create_chronicle: 'Chronique créée',
      add_readings: 'Ajout de relevés',
      edit_readings: 'Relevés modifiés',
      edit_protocol: 'Protocole modifié',
      edit_chronicle: 'Informations de la chronique modifiées',
      delete_chronicles: 'Chronique mise à la corbeille',
      undo: 'Annulation',
    },
    keep: 'Un changement ne vous convient pas ? Vous pouvez l’annuler ici, pendant 30 jours.',
    by: 'par {name}',
    byYou: 'par vous',
    detail: 'Détail',
    summary: 'Résumé technique, en anglais :',
    protocol: {
      given_by_user: 'Protocole : l’IA déclare que vous l’avez donné.',
      built_with_user: 'Protocole : l’IA déclare l’avoir construit avec vous.',
      from_user_notes: 'Protocole : l’IA déclare l’avoir déduit de vos notes, avec votre accord.',
      goal: 'Ce que vous voulez observer :',
      hypotheses: 'Vos hypothèses :',
    },
    blocked: {
      later: 'Pour annuler ce changement, annulez d’abord les plus récents de cette chronique.',
      expired: 'Ne peut plus être annulé : trop ancien, ou chronique supprimée par vous.',
    },
    restore: 'Restaurer la chronique',
    restoreLabel: 'Restaurer la chronique : {name}',
    restored: 'Chronique restaurée.',
    undoLabel: 'Annuler : {action}',
    undone: 'Changement annulé.',
    undoneManual: 'Changement annulé, ainsi que ce que vous aviez modifié depuis.',
    undoneDisplay:
      'Changement annulé. Les couleurs et réglages d’affichage modifiés depuis sont aussi revenus en arrière.',
    undoneManualDisplay:
      'Changement annulé, ainsi que ce que vous aviez modifié depuis, couleurs et réglages d’affichage compris.',
    undoneHere: 'Pour les retrouver, utilisez «\u00a0Annuler\u00a0» sur la nouvelle ligne «\u00a0Annulation\u00a0».',
    undoneElsewhere:
      'Pour les retrouver, annulez cette annulation dans Préférences › Assistants IA.',
    laterTitle: 'Annuler aussi les changements suivants ?',
    laterMessage:
      'L’IA a modifié cette chronique depuis. Revenir à cet état annule aussi ses changements plus récents.',
    laterConfirm: 'Tout annuler',
    laterCancel: 'Ne rien annuler',
    errors: {
      RECORDING_IN_PROGRESS:
        'Cette chronique est en cours d’enregistrement. Terminez l’enregistrement, puis réessayez.',
      UNDO_EXPIRED: 'ActoGraph ne garde plus l’état d’avant ce changement.',
      ALREADY_UNDONE: 'Ce changement est déjà annulé.',
      CHRONICLE_QUOTA_REACHED:
        'Vous avez atteint le nombre maximal de chroniques. Supprimez-en une, puis réessayez.',
      other: 'Le changement n’a pas pu être annulé. Réessayez.',
    },
  },
  notice: {
    changed: 'Votre IA a modifié cette chronique',
    undone: 'Cette chronique est revenue en arrière',
    deleted: 'Cette chronique est à la corbeille',
    changedMessage:
      'Ce que vous voyez n’est plus à jour. Rechargez la chronique pour continuer à la modifier.',
    deletedMessage: 'Elle n’est plus dans vos chroniques. Fermez-la pour continuer.',
    deletedByAssistant: 'Votre IA vient de la supprimer. Vous pouvez annuler, ou la fermer.',
    panelMessage: 'Rechargez-la depuis la fenêtre principale d’ActoGraph pour continuer.',
    panelDeletedMessage: 'Fermez-la depuis la fenêtre principale d’ActoGraph.',
    failed: 'La chronique n’a pas pu être rechargée. Réessayez.',
    reload: 'Recharger',
    undoChange: 'Annuler ce changement',
    undoDelete: 'Annuler la suppression',
    close: 'Fermer la chronique',
  },
  toast: {
    create: 'Votre IA a créé une chronique. | Votre IA a créé {count} chroniques.',
    modify: 'Votre IA a modifié une chronique. | Votre IA a modifié {count} chroniques.',
    delete:
      'Votre IA a mis une chronique à la corbeille. | Votre IA a mis {count} chroniques à la corbeille.',
    undoFailed:
      'L’annulation n’a pas abouti. Ouvrez Préférences, Assistants IA, pour voir ce qui a été fait.',
  },
};
