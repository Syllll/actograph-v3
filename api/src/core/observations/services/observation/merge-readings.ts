import {
  AUTO_CORRECT_SYNTH_NAMES,
  autoCorrectReadings,
  compareReadingsByTime,
  type IReading,
  ReadingTypeEnum,
  splitReadingsBySession,
} from '@actograph/core';

type SourceReading = Pick<
  IReading,
  'id' | 'name' | 'description' | 'type' | 'dateTime' | 'sortOrder'
>;
type MergedReading = Pick<
  IReading,
  'name' | 'description' | 'type' | 'dateTime'
>;

interface Session {
  start: MergedReading;
  stop: MergedReading;
  /** Tout ce qui n'est ni Début ni Fin ; `order` départage un même instant. */
  content: Array<{ reading: MergedReading; order: number }>;
}

const START_NAME = 'Début de la chronique';
/** Noms des relevés ajoutés par la correction automatique. */
const ADDED_READING_NAMES: Readonly<Record<string, string>> = {
  [AUTO_CORRECT_SYNTH_NAMES.chronicleEnd]: 'Fin de la chronique',
  [AUTO_CORRECT_SYNTH_NAMES.pauseStart]: 'Début de pause',
  [AUTO_CORRECT_SYNTH_NAMES.pauseEnd]: 'Fin de pause',
};
const timeOf = (reading: MergedReading): number => reading.dateTime.getTime();

/**
 * Séances d'une source, chacune avec son Début et sa Fin : la correction
 * automatique pose une Fin manquante après le dernier relevé.
 */
function readSessions(readings: readonly SourceReading[]): Session[] {
  const sorted = [...readings].sort(compareReadingsByTime);
  const { correctedReadings } = autoCorrectReadings(sorted, true);
  const named = correctedReadings.map((reading) => ({
    ...reading,
    name: ADDED_READING_NAMES[reading.name ?? ''] ?? reading.name,
  }));
  return splitReadingsBySession(named).map((session) => {
    const [first] = session;
    const last = session[session.length - 1];
    const hasStart = first.type === ReadingTypeEnum.START;
    // Un relevé ajouté par la correction reste derrière celui qui le précède.
    let order = -1;
    return {
      start: hasStart
        ? first
        : {
            name: START_NAME,
            type: ReadingTypeEnum.START,
            dateTime: first.dateTime,
          },
      stop: last,
      content: session.slice(hasStart ? 1 : 0, -1).map((reading) => {
        order = reading.sortOrder ?? reading.id ?? order;
        return { reading, order };
      }),
    };
  });
}

/**
 * Réunit les séances de plusieurs chroniques. Chaque séance garde son Début et
 * sa Fin, pour que le graphe et les statistiques les prennent toutes en compte ;
 * celles qui se chevauchent n'en forment qu'une, du premier Début à la dernière
 * Fin. Deux séances qui se touchent restent distinctes.
 *
 * Les relevés sont rendus dans l'ordre à enregistrer. Les horodatages doivent
 * être valides.
 */
export function mergeSourceReadings(
  sources: ReadonlyArray<readonly SourceReading[]>,
): MergedReading[] {
  const sessions = sources
    .flatMap(readSessions)
    .sort((a, b) => timeOf(a.start) - timeOf(b.start));

  const merged: Session[] = [];
  for (const session of sessions) {
    const current = merged[merged.length - 1];
    if (!current || timeOf(session.start) >= timeOf(current.stop)) {
      merged.push(session);
      continue;
    }
    current.content.push(...session.content);
    if (timeOf(session.stop) > timeOf(current.stop)) {
      current.stop = session.stop;
    }
  }

  return merged.flatMap(({ start, content, stop }) => [
    start,
    ...content
      .sort(
        (a, b) => timeOf(a.reading) - timeOf(b.reading) || a.order - b.order,
      )
      .map(({ reading }) => reading),
    stop,
  ]);
}

/**
 * Décalage (ms) qui place la seconde chronique juste après la première. Deux
 * chronomètres partent du même zéro : sans décalage, leurs séances se
 * superposeraient. `0` si l'une des deux est vide.
 */
export function computeEndToEndOffset(
  first: readonly SourceReading[],
  second: readonly SourceReading[],
): number {
  const firstSessions = readSessions(first);
  const secondSessions = readSessions(second);
  if (!firstSessions.length || !secondSessions.length) return 0;
  return (
    timeOf(firstSessions[firstSessions.length - 1].stop) -
    timeOf(secondSessions[0].start)
  );
}
