export default {
  title: 'Assistants IA (MCP)',
  intro: 'Laissez votre assistant IA (Claude, ChatGPT, Cursor…) travailler sur vos chroniques.',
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
  warning: {
    title: 'Autoriser votre assistant IA ?',
    access:
      'Votre assistant IA pourra lire, créer, modifier et supprimer vos chroniques sans vous demander à chaque fois.',
    confirmations:
      'Trois actions vous demanderont toujours votre accord : supprimer une chronique, la vider, et revenir en arrière par-dessus vos propres changements.',
    undo: 'Tout ce qu’il fait peut être annulé depuis cet écran, pendant 30 jours.',
    off: 'Vous pouvez couper cet accès à tout moment.',
    accept: 'J’ai compris, autoriser',
    cancel: 'Ne pas autoriser',
  },
  disable: {
    title: 'Couper l’accès de l’IA ?',
    messageDesktop: 'L’accès est coupé immédiatement et la clé est supprimée.',
    messageWeb: 'L’accès est coupé immédiatement et les applications connectées sont déconnectées.',
    confirm: 'Couper l’accès',
    cancel: 'Garder l’accès',
  },
  desktop: {
    listening: 'Prêt. ActoGraph doit rester ouvert pour que votre IA travaille.',
    stopped: 'L’accès est activé, mais ActoGraph n’écoute pas encore. Actualisez dans un instant.',
    errors: {
      'listen-failed':
        'ActoGraph n’a pas pu ouvrir l’accès local. Un antivirus ou un pare-feu le bloque peut-être.',
      'endpoint-file-failed':
        'ActoGraph n’a pas pu écrire le fichier qui permet à votre IA de le trouver. Vérifiez l’espace disque.',
      internal: 'L’accès n’a pas pu démarrer. Redémarrez ActoGraph.',
    },
    refresh: 'Actualiser l’état',
    noKey: 'Créez une clé, puis collez la configuration dans votre assistant.',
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
    keyOnce: 'Copiez-la maintenant : vous ne la reverrez pas.',
    keyPlaceholder: 'COLLEZ_VOTRE_CLE_ICI',
    configTitle: 'Configuration à coller',
    configWithoutKey:
      'La clé n’est plus affichée. Remplacez {placeholder} par la vôtre, ou créez-en une nouvelle.',
    configFailed: 'ActoGraph n’a pas pu préparer la configuration.',
    client: 'Votre assistant',
    hints: {
      'claude-desktop':
        'Dans Claude Desktop : Paramètres, Développeur, Modifier la configuration. Collez ce texte, puis redémarrez Claude.',
      'claude-code': 'Collez cette commande dans un terminal.',
      cursor: 'Collez ce texte dans le fichier .cursor/mcp.json de votre dossier personnel.',
      vscode:
        'Dans VS Code, lancez la commande « MCP: Open User Configuration », puis collez ce texte.',
    },
    merge: 'Si le fichier contient déjà d’autres serveurs, ajoutez seulement l’entrée {name}.',
  },
  history: {
    title: 'Ce que l’IA a fait',
    refresh: 'Actualiser',
    empty: 'Rien pour le moment.',
    loadFailed: 'La liste n’a pas pu être lue.',
    deletedChronicle: 'Chronique qui n’existe plus',
    status: { undone: 'Annulé' },
    kinds: {
      create: 'Création',
      modify: 'Modification',
      delete: 'Mise à la corbeille',
      undo: 'Annulation',
    },
    undoLabel: 'Annuler : {summary}',
    undone: 'Changement annulé.',
    undoneManual:
      'Changement annulé, ainsi que ce que vous aviez modifié depuis. Annulez cette annulation pour le retrouver.',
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
