/** Shared error keys. Callers choose the language at display time. */
export const projectMessages = {
  fr: {
    PROJECT_INVALID:
      'Cette modification du projet n’a pas pu être enregistrée. Vérifiez les noms et les choix saisis.',
    PROJECT_FILE_INVALID:
      'Le fichier de projet est incomplet, endommagé ou d’une version incompatible.',
    PROJECT_TOO_LARGE:
      'Le projet dépasse la taille autorisée. Un fichier de projet est limité à 25 Mio sur le web et à 100 Mio sur le bureau.',
    PROJECT_EXPORT_CHRONICLE:
      'La chronique « {name} » ne peut pas être exportée dans un fichier de projet. Retirez-la du projet ou corrigez son protocole.',
    PROJECT_TOO_MANY_READINGS:
      'Ce projet contient trop de relevés pour la version web (300 000 au plus). Retirez des chroniques ou utilisez l’application de bureau.',
    PROJECT_IMPORT_BUSY:
      'Un autre import de projet est en cours. Réessayez dans quelques instants.',
    PROJECT_NOT_FOUND: 'Ce projet ou l’une de ses chroniques est introuvable.',
    PROJECT_CONFLICT:
      'Le projet ou un protocole a changé. Rouvrez le projet avant de reprendre vos modifications.',
    PROJECT_PARCOURS:
      'Un Parcours se lit en dates et en années. Il ne peut pas être comparé aux durées observées dans un projet.',
    PROJECT_DUPLICATE:
      'Des chroniques de ce projet ont été faites au même moment ou ont des relevés en commun. Tant que vous n’avez pas indiqué si elles montrent la même chose, ActoGraph les compte séparément dans les statistiques.',
    PROJECT_SMALL_SAMPLE:
      'Il y a peu de chroniques par groupe. Les écarts décrivent vos observations, ils ne suffisent pas pour conclure au-delà.',
    PROJECT_OWN:
      'Le protocole d’une partie des chroniques ne contient pas ces observables. Regardez ces chiffres séparément, sans les comparer d’un groupe à l’autre.',
    PROJECT_CRITERIA: ['Moment', 'Lieu', 'Personne observée', 'Créneau'],
  },
  en: {
    PROJECT_INVALID:
      'This change to the project could not be saved. Check the names and choices you entered.',
    PROJECT_FILE_INVALID: 'The project file is incomplete, damaged or in an unsupported version.',
    PROJECT_TOO_LARGE:
      'The project exceeds the size limit. Project files are limited to 25 MiB on the web and 100 MiB on the desktop.',
    PROJECT_EXPORT_CHRONICLE:
      'The chronicle “{name}” cannot be exported in a project file. Remove it from the project or fix its protocol.',
    PROJECT_TOO_MANY_READINGS:
      'This project holds too many readings for the web version (300,000 at most). Remove chronicles or use the desktop application.',
    PROJECT_IMPORT_BUSY: 'Another project import is in progress. Try again in a moment.',
    PROJECT_NOT_FOUND: 'The project or one of its chronicles could not be found.',
    PROJECT_CONFLICT:
      'The project or a protocol has changed. Reopen the project before editing it again.',
    PROJECT_PARCOURS:
      'A life course uses dates and years. It cannot be compared with the durations observed in a project.',
    PROJECT_DUPLICATE:
      'Some chronicles in this project were made at the same time or share readings. Until you say whether they show the same thing, ActoGraph counts them separately in the statistics.',
    PROJECT_SMALL_SAMPLE:
      'There are few chronicles per group. The differences describe your observations, they are not enough to conclude beyond them.',
    PROJECT_OWN:
      'The protocol of some chronicles does not contain these observables. Look at these figures separately, without comparing them between groups.',
    PROJECT_CRITERIA: ['Time', 'Place', 'Person observed', 'Time slot'],
  },
} as const;

export function projectErrorMessage(
  error: { code: keyof (typeof projectMessages)['en']; chronicle?: string },
  language: 'fr' | 'en' = 'en',
) {
  const text = projectMessages[language][error.code];
  return typeof text === 'string' ? text.replace('{name}', error.chronicle ?? '') : '';
}
