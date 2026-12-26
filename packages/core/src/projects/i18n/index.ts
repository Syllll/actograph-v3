/** Shared error keys. Callers choose the language at display time. */
export const projectMessages = {
  fr: {
    PROJECT_INVALID: 'Vérifiez le nom, les critères et les rapprochements du projet.',
    PROJECT_FILE_INVALID:
      'Le fichier de projet est incomplet, endommagé ou d’une version incompatible.',
    PROJECT_TOO_LARGE:
      'Le projet dépasse la taille autorisée. Un fichier de projet est limité à 100 Mio.',
    PROJECT_NOT_FOUND: 'Ce projet ou l’une de ses chroniques est introuvable.',
    PROJECT_CONFLICT:
      'Le projet ou un protocole a changé. Rouvrez le projet avant de reprendre vos modifications.',
    PROJECT_PARCOURS:
      'Un Parcours se lit en dates et en années. Il ne peut pas être comparé aux durées observées dans un projet.',
    PROJECT_DUPLICATE:
      'Une séance semble déjà présente dans une autre chronique. Elle pourrait compter deux fois.',
    PROJECT_SMALL_SAMPLE:
      'Avec si peu de chroniques par groupe, un écart décrit vos observations, il ne prouve rien au-delà.',
    PROJECT_OWN: 'Ailleurs, ce temps a pu être noté sous un autre observable.',
    PROJECT_CRITERIA: ['Moment', 'Lieu', 'Personne observée', 'Créneau'],
  },
  en: {
    PROJECT_INVALID: 'Check the project name, criteria and matches.',
    PROJECT_FILE_INVALID: 'The project file is incomplete, damaged or in an unsupported version.',
    PROJECT_TOO_LARGE: 'The project exceeds the size limit. Project files are limited to 100 MiB.',
    PROJECT_NOT_FOUND: 'The project or one of its chronicles could not be found.',
    PROJECT_CONFLICT:
      'The project or a protocol has changed. Reopen the project before editing it again.',
    PROJECT_PARCOURS:
      'A life course uses dates and years. It cannot be compared with the durations observed in a project.',
    PROJECT_DUPLICATE: 'A session seems to appear in another chronicle. It could be counted twice.',
    PROJECT_SMALL_SAMPLE:
      'With so few chronicles per group, differences describe your observations only.',
    PROJECT_OWN: 'This time may have been recorded under another observable elsewhere.',
    PROJECT_CRITERIA: ['Time', 'Place', 'Person observed', 'Time slot'],
  },
} as const;
