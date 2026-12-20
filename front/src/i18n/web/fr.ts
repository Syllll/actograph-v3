export default {
  dialogs: { createObservation: { electronUnavailable: 'Votre navigateur ne peut pas ouvrir ce fichier.' } },
  services: { electronRequired: 'Cette opération sur le fichier est indisponible dans votre navigateur.' },
  drawer: { localAccount: 'Mon compte étudiant', accountMenuTooltip: 'Compte et préférences' },
  licenseUi: {
    accessStudent: 'Accès étudiant',
    studentStatsNotice: 'Statistiques affichées en accès étudiant.',
  },
  miniGraph: {
    detach: 'Détacher le mini-graphe',
    ownerGone: 'L’onglet d’observation n’est plus disponible.',
    popupFailed: 'Autorisez les fenêtres pop-up pour détacher le mini-graphe.',
  },
  chronicle: {
    welcomeTitle: 'Bienvenue sur ActoGraph Étudiant',
    importFromJchronic: 'Fichier .jchronic ou .chronic',
  },
  chronicleActions: {
    exportSavedTo: 'Fichier téléchargé : {path}',
    openContainingFolder: 'Téléchargements',
  },
  observation: {
    popoutVideoTooltip: 'Détacher la vidéo',
    popoutVideoActive: 'Vidéo détachée',
    popoutButtonsActive: 'Boutons détachés',
    videoMissingAtPath: 'Sélectionnez à nouveau la vidéo « {fileName} ».',
    videoNotFoundTitle: 'Sélectionnez à nouveau la vidéo',
    videoNotFoundCaption: 'La vidéo reste sur votre ordinateur. Sélectionnez « {fileName} » pour reprendre la lecture.',
    videoDecodeFailedState: 'Votre navigateur ne peut pas lire « {fileName} ».',
    videoDecodeFailedCaption: 'Vérifiez que le format de « {fileName} » est pris en charge par votre navigateur.',
    selectNewVideoFile: 'Sélectionner la vidéo',
  },
  help: { title: 'Aide ActoGraph Étudiant', credits: 'ActoGraph, logiciel d’observation comportementale' },
};
