/**
 * Le relevé Début (START) fait foi : ce qui le précède n'apparaît ni dans le
 * graphe ni dans les statistiques. En saisie manuelle, quand une date saisie
 * précède le Début, on propose de le reculer. Rien n'est déplacé sans accord.
 */
import { useI18n } from 'vue-i18n';
import {
  findReadingsBeforeStart,
  getLocalTimeZone,
  getObservationTimeZone,
  TimeDisplayFormatEnum,
  type IReading as ICoreReading,
} from '@actograph/core';
import { useObservation } from 'src/composables/use-observation';
import { confirmDialog } from 'src/utils/dialog-promise';
import ReadingsConfirmDialog from 'src/pages/userspace/observation/_components/readings-side/ReadingsConfirmDialog.vue';
import { formatRangeTime } from 'src/pages/userspace/observation/_components/readings-side/range-time-text';

// Une seule proposition à la fois, même si plusieurs champs sont validés d'un coup.
let asking = false;

export const useChronicleStart = () => {
  const { t } = useI18n();
  const observation = useObservation();

  const readingsBeforeStart = () => findReadingsBeforeStart(
    observation.readings.sharedState.currentReadings as unknown as ICoreReading[]);

  /** À appeler après la saisie d'une date : ne demande rien si elle suit le Début. */
  const proposeStartMove = async (entered: Date): Promise<void> => {
    const current = observation.sharedState.currentObservation;
    if (asking || current?.meta?.entryMode !== 'manual') return;
    const before = readingsBeforeStart();
    if (!before || entered.getTime() >= new Date(before.start.dateTime).getTime()) return;

    const chronometer = observation.isChronometerMode.value;
    const options = {
      kind: chronometer
        ? 'duration' as const
        : current.meta?.timeDisplayFormat === TimeDisplayFormatEnum.DateOnly ? 'date' as const : 'calendar' as const,
      timeZone: getObservationTimeZone(current.meta) ?? getLocalTimeZone(),
      durationOrigin: chronometer ? observation.chronometerMethods.getT0() : null,
    };
    const date = formatRangeTime(before.earliest, options);
    const start = formatRangeTime(new Date(before.start.dateTime), options);
    // Dates seules, même jour : seule l'heure cachée diffère, il n'y a rien à demander.
    if (options.kind !== 'date' || date !== start) {
      asking = true;
      try {
        const accepted = await confirmDialog({
          component: ReadingsConfirmDialog,
          componentProps: {
            title: t('readingsUi.moveStartTitle'),
            message: t('readingsUi.moveStartMessage', { start, date }),
            okLabel: t('readingsUi.moveStartOk'),
            cancelLabel: t('readingsUi.moveStartKeep'),
          },
        });
        if (!accepted) return;
      } finally {
        asking = false;
      }
    }
    // Relevés relus : ils ont pu changer pendant la question.
    const latest = readingsBeforeStart();
    if (observation.sharedState.currentObservation?.id !== current.id || !latest) return;
    observation.readings.methods.moveStartTo(latest.earliest);
  };

  return { proposeStartMove };
};
