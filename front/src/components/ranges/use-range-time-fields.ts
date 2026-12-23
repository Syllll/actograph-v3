/**
 * Champs de début et de fin d'une plage, partagés par le dialogue
 * (`RangeEditDialog`) et le panneau ancré (`RangeEditPanel`) : textes saisis,
 * masque, lecture des instants et validations (fin facultative, fin après le
 * début, plage d'un seul jour en dates seules). Une année ou un mois seuls
 * valent leur premier jour pour le début, leur dernier pour la fin
 * (`expandRangeTimeText`) ; `normalize` réécrit le champ en entier.
 */
import { computed, reactive } from 'vue';
import { parseCalendarDateTimeInTimeZone } from '@actograph/core';
import {
  expandRangeTimeText,
  formatRangeTime,
  RANGE_TIME_MASKS,
  readRangeTimeField,
  type RangeTimeKind,
} from 'src/pages/userspace/observation/_components/readings-side/range-time-text';

export interface RangeTimeFieldsSource {
  timeKind: RangeTimeKind;
  timeZone: string;
  durationOrigin: Date | null;
  initial?: { start?: Date | null; end?: Date | null } | null;
}

export const useRangeTimeFields = (source: RangeTimeFieldsSource) => {
  const timeOptions = computed(() => ({
    kind: source.timeKind,
    timeZone: source.timeZone,
    durationOrigin: source.durationOrigin,
  }));

  const fields = reactive({
    startText: formatRangeTime(source.initial?.start ?? null, timeOptions.value),
    endText: formatRangeTime(source.initial?.end ?? null, timeOptions.value),
  });

  const mask = computed(() => RANGE_TIME_MASKS[source.timeKind]);
  const isBlank = (text: string) => !text || !/\d/.test(text);

  const startText = computed(() => expandRangeTimeText(fields.startText, 'start', source.timeKind));
  const endText = computed(() => expandRangeTimeText(fields.endText, 'end', source.timeKind));
  const start = computed(() =>
    readRangeTimeField(startText.value, source.initial?.start ?? null, timeOptions.value));
  const end = computed(() => {
    if (isBlank(fields.endText)) return null;
    const read = readRangeTimeField(endText.value, source.initial?.end ?? null, timeOptions.value);
    // Dates seules : une plage d'un seul jour va jusqu'à la fin de ce jour.
    if (read && start.value && source.timeKind === 'date' && endText.value === startText.value
      && read.getTime() <= start.value.getTime()) {
      return parseCalendarDateTimeInTimeZone(`${endText.value} 23:59:00`, source.timeZone);
    }
    return read;
  });
  /** Réécrit une saisie abrégée lisible (année, mois) en date entière. */
  const normalize = (edge: 'start' | 'end') => {
    const expanded = edge === 'start' ? startText.value : endText.value;
    const value = edge === 'start' ? start.value : end.value;
    if (!value) return;
    if (edge === 'start') fields.startText = expanded;
    else fields.endText = expanded;
  };
  const startInvalid = computed(() => fields.startText !== '' && !start.value);
  const endInvalid = computed(() => !isBlank(fields.endText) && !end.value);
  const endBeforeStart = computed(() =>
    !!start.value && !!end.value && end.value.getTime() <= start.value.getTime());
  /** Début lisible, fin vide ou lisible et après le début. */
  const timesValid = computed(() => !!start.value && !endInvalid.value && !endBeforeStart.value);

  return { fields, mask, start, end, startInvalid, endInvalid, endBeforeStart, timesValid, normalize };
};
