/**
 * Type de la chronique ouverte et changement de type. Les règles sont dans
 * `@actograph/core` ; ce module fournit l'état de l'app et envoie le PATCH.
 * Ni dialogue ni notification ici : l'appelant présente le plan et le résultat.
 */
import { computed } from 'vue';
import {
  ANNOTATIONS_META_KEY,
  CHRONICLE_TIME_BASIS_MODES,
  ObservationModeEnum as CoreObservationModeEnum,
  getReadingRef,
  hasMissingStopReading,
  hasOnlyAutomaticStart,
  planChronicleConversion,
  readAnnotations,
  resolveChronicleType,
  shiftAnnotations,
  writeAnnotations,
  type ChronicleConversionContext,
  type ChronicleConversionPlan,
  type ChronicleTypeId,
  type IReading as ICoreReading,
} from '@actograph/core';
import { ObservationModeEnum, type IReading } from '@services/observations/interface';
import { useObservation } from 'src/composables/use-observation';
import { useObservationEditable } from 'src/composables/use-observation-editable';
import { observationGraphMetaPersistQueue } from 'src/utils/observation-meta-update';
import { CHRONOMETER_T0 } from 'src/utils/chronometer.constants';
import { CHRONICLE_TYPE_PRESENTATION, type ChronicleTypePresentation } from './presentation';

/** Choix de l'utilisateur ; le reste du contexte est lu dans l'état de l'app. */
export type ChronicleConversionOptions = Pick<ChronicleConversionContext, 'videoPath' | 'timeBasis'>;

export type ChronicleConversionResult =
  | { status: 'done'; plan: ChronicleConversionPlan }
  /**
   * Rien n'a été envoyé. `plan.blockers` et `plan.needsVideoFile` disent
   * pourquoi ; si `plan.patch` existe, c'est que la chronique n'est pas
   * modifiable ici. `plan` est `null` sans chronique ouverte.
   */
  | { status: 'refused'; plan: ChronicleConversionPlan | null }
  | { status: 'error'; plan: ChronicleConversionPlan; error: unknown };

/** Les deux énumérations ont les mêmes valeurs, mais TypeScript les distingue. */
const FRONT_MODES: Readonly<Record<CoreObservationModeEnum, ObservationModeEnum>> = {
  [CoreObservationModeEnum.Calendar]: ObservationModeEnum.Calendar,
  [CoreObservationModeEnum.Chronometer]: ObservationModeEnum.Chronometer,
};

/**
 * Ancrages des annotations quand la base de temps change : leur décalage à
 * l'origine est conservé. L'origine d'une durée est `CHRONOMETER_T0`. Celle
 * des dates est le Début automatique que la conversion retire, à défaut la
 * première annotation ; vers des dates, c'est `now`, là où le nouveau Début
 * sera posé.
 */
function convertedAnnotations(
  meta: unknown,
  mode: CoreObservationModeEnum | undefined,
  start: IReading | null,
  now: Date,
): Record<string, unknown> {
  if (mode === undefined) return {};
  const state = readAnnotations(meta);
  if (state.readOnly || !state.items.length) return {};
  const zero = CHRONOMETER_T0.getTime();
  const delta = mode === CHRONICLE_TIME_BASIS_MODES.calendar
    ? now.getTime() - zero
    : zero - (start ? new Date(start.dateTime).getTime() : Math.min(...state.items.map((item) => item.at)));
  return { [ANNOTATIONS_META_KEY]: writeAnnotations(shiftAnnotations(state, delta)) };
}

export const useChronicleType = () => {
  const observation = useObservation();
  const { sharedState } = observation;
  const editable = useObservationEditable();

  /** Type de la chronique ouverte, `null` sans chronique. */
  const type = computed<ChronicleTypeId | null>(() =>
    sharedState.currentObservation ? resolveChronicleType(sharedState.currentObservation) : null);

  const presentation = computed<ChronicleTypePresentation | null>(() =>
    type.value ? CHRONICLE_TYPE_PRESENTATION[type.value] : null);

  /** Le Début posé par `ensureManualStart`, s'il est le seul relevé d'une saisie manuelle. */
  const automaticStart = (): IReading | null => {
    const { currentReadings } = observation.readings.sharedState;
    return hasOnlyAutomaticStart(sharedState.currentObservation, currentReadings) ? currentReadings[0] : null;
  };

  /** Remet le Début supprimé quand la conversion n'a finalement pas lieu. */
  const restoreAutomaticStart = ({ name, description, type: readingType, dateTime }: IReading) => {
    const { methods } = observation.readings;
    methods.selectReading(methods.addReading({
      name: name ?? undefined, description: description ?? undefined, type: readingType, dateTime,
    }));
  };

  /** Ce que donnerait la conversion, sans rien écrire (`null` sans chronique). */
  const planConversion = (
    target: ChronicleTypeId,
    options: ChronicleConversionOptions = {},
  ): ChronicleConversionPlan | null => {
    if (!sharedState.currentObservation) return null;
    const { currentReadings } = observation.readings.sharedState;
    const hasAutomaticStart = automaticStart() !== null;
    return planChronicleConversion(sharedState.currentObservation, target, {
      ...options,
      hasReadings: currentReadings.length > 0 && !hasAutomaticStart,
      hasAutomaticStart,
      missingEnd: hasMissingStopReading(currentReadings as unknown as ICoreReading[]),
      // Une pause garde `startTime` : la session est toujours en cours.
      recording: sharedState.isPlaying || sharedState.startTime != null,
      recordingStarted: sharedState.isPlaying || sharedState.elapsedTime > 0,
    });
  };

  /**
   * Change le type en une seule requête (`mode`, `videoPath` et `meta`).
   *
   * La requête passe seule dans la file d'écriture de `meta`
   * (`runExclusive`) : les réglages en attente partent d'abord, ceux posés
   * pendant la conversion partent après, et la bascule d'interface est
   * refusée entre-temps. Une écriture préparée pour l'ancien type ne peut donc
   * pas remplacer le nouveau. `schedule` ne convient pas : il n'envoie que
   * `meta` et peut réunir ce morceau à d'autres. Le plan est refait à ce
   * moment, l'état ayant pu changer pendant l'attente.
   *
   * Un Début automatique qui ne vaut plus (`dropsAutomaticStart`) est supprimé
   * avant le PATCH, par le lot habituel des relevés : rien n'est modifié
   * localement si l'API refuse, et les autres fenêtres reçoivent le résultat.
   * Sans cette suppression, pas de conversion ; si c'est le PATCH qui échoue,
   * le Début est remis.
   */
  const convertTo = async (
    target: ChronicleTypeId,
    options: ChronicleConversionOptions = {},
  ): Promise<ChronicleConversionResult> => {
    const id = sharedState.currentObservation?.id;
    const requested = planConversion(target, options);
    if (!id || !requested?.patch || !editable.value) return { status: 'refused', plan: requested };

    return observationGraphMetaPersistQueue.runExclusive(id, async (): Promise<ChronicleConversionResult> => {
      // Une autre chronique a été ouverte pendant l'attente.
      if (sharedState.currentObservation?.id !== id) return { status: 'refused', plan: requested };
      const isStillOpen = () => sharedState.currentObservation?.id === id;
      let plan = planConversion(target, options);
      if (!plan?.patch || !editable.value) return { status: 'refused', plan };

      // Lu avant d'être retiré : il situe l'origine d'une chronique en dates.
      const start = automaticStart();
      const removedStart = plan.dropsAutomaticStart ? start : null;
      if (removedStart) {
        try {
          await observation.readings.methods.applyRangeOperations([
            { type: 'delete', readingId: getReadingRef(removedStart) },
          ]);
        } catch (error) {
          console.error('Failed to remove the automatic start:', error);
          return { status: 'error', plan, error };
        }
        // Chronique fermée entre-temps : son Début sera reposé à la prochaine ouverture.
        if (!isStillOpen()) return { status: 'refused', plan };
        // Un relevé a pu arriver d'une autre fenêtre.
        const current = planConversion(target, options);
        if (!current?.patch || !editable.value) {
          if (editable.value) restoreAutomaticStart(removedStart);
          return { status: 'refused', plan: current };
        }
        plan = current;
      }

      const now = new Date();
      const { mode, videoPath, meta } = plan.patch as NonNullable<ChronicleConversionPlan['patch']>;
      try {
        await observation.methods.updateObservation(id, {
          ...(mode !== undefined ? { mode: FRONT_MODES[mode] } : {}),
          ...(videoPath !== undefined ? { videoPath } : {}),
          meta: { ...meta, ...convertedAnnotations(sharedState.currentObservation?.meta, mode, start, now) },
        });
      } catch (error) {
        console.error('Failed to convert chronicle type:', error);
        if (removedStart && isStillOpen() && editable.value) restoreAutomaticStart(removedStart);
        return { status: 'error', plan, error };
      }
      if (isStillOpen() && editable.value) await observation.methods.ensureManualStart(now);
      return { status: 'done', plan };
    });
  };

  return {
    type,
    presentation,
    /** Vrai si la chronique ouverte peut changer de type ici (avant toute règle de conversion). */
    canConvert: editable,
    planConversion,
    convertTo,
  };
};
