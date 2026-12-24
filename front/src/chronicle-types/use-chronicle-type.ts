/**
 * Type de la chronique ouverte et changement de type. Les règles sont dans
 * `@actograph/core` ; ce module fournit l'état de l'app et envoie le PATCH.
 * Ni dialogue ni notification ici : l'appelant présente le plan et le résultat.
 */
import { computed } from 'vue';
import {
  ObservationModeEnum as CoreObservationModeEnum,
  planChronicleConversion,
  resolveChronicleType,
  type ChronicleConversionContext,
  type ChronicleConversionPlan,
  type ChronicleTypeId,
} from '@actograph/core';
import { ObservationModeEnum } from '@services/observations/interface';
import { useObservation } from 'src/composables/use-observation';
import { useObservationEditable } from 'src/composables/use-observation-editable';
import { observationGraphMetaPersistQueue } from 'src/utils/observation-meta-update';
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

export const useChronicleType = () => {
  const observation = useObservation();
  const { sharedState } = observation;
  const editable = useObservationEditable();

  /** Type de la chronique ouverte, `null` sans chronique. */
  const type = computed<ChronicleTypeId | null>(() =>
    sharedState.currentObservation ? resolveChronicleType(sharedState.currentObservation) : null);

  const presentation = computed<ChronicleTypePresentation | null>(() =>
    type.value ? CHRONICLE_TYPE_PRESENTATION[type.value] : null);

  /** Ce que donnerait la conversion, sans rien écrire (`null` sans chronique). */
  const planConversion = (
    target: ChronicleTypeId,
    options: ChronicleConversionOptions = {},
  ): ChronicleConversionPlan | null => {
    if (!sharedState.currentObservation) return null;
    return planChronicleConversion(sharedState.currentObservation, target, {
      ...options,
      hasReadings: observation.readings.sharedState.currentReadings.length > 0,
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
      const plan = planConversion(target, options);
      if (!plan?.patch || !editable.value) return { status: 'refused', plan };
      const { mode, videoPath, meta } = plan.patch;
      try {
        await observation.methods.updateObservation(id, {
          ...(mode !== undefined ? { mode: FRONT_MODES[mode] } : {}),
          ...(videoPath !== undefined ? { videoPath } : {}),
          meta,
        });
      } catch (error) {
        console.error('Failed to convert chronicle type:', error);
        return { status: 'error', plan, error };
      }
      if (sharedState.currentObservation?.id === id && editable.value) await observation.methods.ensureManualStart();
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
