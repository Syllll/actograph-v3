/**
 * Le relevé Début (START) fait foi : ce qui le précède n'apparaît ni dans le
 * graphe ni dans les statistiques. En saisie manuelle, quand une date saisie
 * précède le Début, on propose de le reculer ; de même après un import de
 * relevés plus anciens. Rien n'est déplacé sans accord.
 */
import { useI18n } from 'vue-i18n';
import {
  findReadingsBeforeStart,
  getLocalTimeZone,
  getObservationTimeZone,
  isManualEntry,
  ReadingTypeEnum,
  TimeDisplayFormatEnum,
  type IReading as ICoreReading,
} from '@actograph/core';
import { useObservation } from 'src/composables/use-observation';
import { confirmDialog } from 'src/utils/dialog-promise';
import ReadingsConfirmDialog from 'src/pages/userspace/observation/_components/readings-side/ReadingsConfirmDialog.vue';
import { formatRangeTime } from 'src/pages/userspace/observation/_components/readings-side/range-time-text';

// Une seule proposition à la fois, même si plusieurs champs sont validés d'un coup.
let asking = false;

/** Question posée avant de reculer le Début ; vrai pour reculer. */
export interface ChronicleStartQuestion {
  title: string;
  message: string;
  okLabel: string;
  cancelLabel: string;
  destructive: boolean;
}

export interface ChronicleStartOptions {
  /** Présentation de la question ; par défaut le dialogue de confirmation des relevés. */
  confirm?: (question: ChronicleStartQuestion) => Promise<boolean>;
}

/** Exécute le recul du Début, par exemple à son tour parmi les écritures du graphe. */
export type StartMoveRunner = (move: () => void) => void | Promise<void>;
const runNow: StartMoveRunner = (move) => move();

const confirmWithDialog = (question: ChronicleStartQuestion): Promise<boolean> => {
  const { destructive: _destructive, ...componentProps } = question;
  return confirmDialog({ component: ReadingsConfirmDialog, componentProps });
};

export const useChronicleStart = (startOptions: ChronicleStartOptions = {}) => {
  const confirm = startOptions.confirm ?? confirmWithDialog;
  const { t } = useI18n();
  const observation = useObservation();

  const readingsBeforeStart = () => findReadingsBeforeStart(
    observation.readings.sharedState.currentReadings as unknown as ICoreReading[]);

  /**
   * À appeler après la saisie d'une date : ne demande rien si elle suit le
   * Début. `run` exécute le recul une fois accepté, au moment qu'il choisit.
   */
  const proposeStartMove = async (entered: Date, run: StartMoveRunner = runNow): Promise<void> => {
    if (!isManualEntry(observation.sharedState.currentObservation)) return;
    const before = readingsBeforeStart();
    if (!before || entered.getTime() >= new Date(before.start.dateTime).getTime()) return;
    await askStartMove('readingsUi.moveStartMessage', run);
  };

  /** Nombre de relevés DATA qui précèdent le Début. */
  const countBeforeStart = (): number => {
    const before = readingsBeforeStart();
    if (!before) return 0;
    const startMs = new Date(before.start.dateTime).getTime();
    return observation.readings.sharedState.currentReadings.filter((reading) =>
      reading.type === ReadingTypeEnum.DATA && new Date(reading.dateTime).getTime() < startMs).length;
  };

  /**
   * À appeler après un import, une fois les relevés rechargés. En calendrier,
   * la proposition vaut aussi hors saisie manuelle : un import peut compléter
   * toute chronique. En chronomètre, le Début d'un enregistrement ne bouge pas.
   * `previousCount` : relevés déjà avant le Début, laissés là en connaissance de cause.
   */
  const proposeStartMoveAfterImport = async (previousCount: number): Promise<void> => {
    const manual = isManualEntry(observation.sharedState.currentObservation);
    if (!manual && observation.isChronometerMode.value) return;
    if (countBeforeStart() <= previousCount) return;
    await askStartMove('readingsUi.moveStartImported');
  };

  const askStartMove = async (messageKey: string, run: StartMoveRunner = runNow): Promise<void> => {
    const current = observation.sharedState.currentObservation;
    const before = readingsBeforeStart();
    if (asking || !current || !before) return;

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
        const accepted = await confirm({
          title: t('readingsUi.moveStartTitle'),
          message: t(messageKey, { start, date }),
          okLabel: t('readingsUi.moveStartOk'),
          cancelLabel: t('readingsUi.moveStartKeep'),
          destructive: false,
        });
        if (!accepted) return;
      } finally {
        asking = false;
      }
    }
    await run(() => {
      // Relevés relus : ils ont pu changer pendant la question.
      const latest = readingsBeforeStart();
      if (observation.sharedState.currentObservation?.id !== current.id || !latest) return;
      observation.readings.methods.moveStartTo(latest.earliest);
    });
  };

  return { proposeStartMove, proposeStartMoveAfterImport, countBeforeStart };
};
