export default {
  dialogs: { createObservation: { electronUnavailable: 'Your browser cannot open this file.' } },
  services: { electronRequired: 'This file operation is unavailable in your browser.' },
  drawer: { localAccount: 'My student account', accountMenuTooltip: 'Account and preferences' },
  licenseUi: {
    accessStudent: 'Student access',
    studentStatsNotice: 'Statistics shown with student access.',
  },
  miniGraph: {
    detach: 'Detach the mini graph',
    ownerGone: 'The observation tab is no longer available.',
    popupFailed: 'Allow pop-ups to detach the mini graph.',
  },
  chronicle: {
    welcomeTitle: 'Welcome to ActoGraph Student',
    importFromJchronic: '.jchronic or .chronic file',
  },
  chronicleActions: {
    exportSavedTo: 'File downloaded: {path}',
    openContainingFolder: 'Downloads',
  },
  observation: {
    popoutVideoTooltip: 'Detach video',
    popoutVideoActive: 'Video detached',
    popoutButtonsActive: 'Buttons detached',
    videoMissingAtPath: 'Select “{fileName}” again.',
    videoNotFoundTitle: 'Select your video again',
    videoNotFoundCaption: 'Your video stays on your computer. Select “{fileName}” to resume playback.',
    videoDecodeFailedState: 'Your browser cannot play “{fileName}”.',
    videoDecodeFailedCaption: 'Check whether your browser supports the format of “{fileName}”.',
    selectNewVideoFile: 'Select video',
  },
  help: { title: 'ActoGraph Student help', credits: 'ActoGraph, behavioral observation software' },
};
