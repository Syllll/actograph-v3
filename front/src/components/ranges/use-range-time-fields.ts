/**
 * Champs de début et de fin d'une plage, partagés par le dialogue
 * (`RangeEditDialog`) et le panneau ancré (`RangeEditPanel`) : textes saisis,
 * masque, lecture des instants et validations (fin facultative, fin après le
 * début, plage d'un seul jour en dates seules). Une année ou un mois seuls
 * valent leur premier jour pour le début, leur dernier pour la fin
 * (`expandRangeTimeText`) ; en quittant le champ (`leave`), la saisie est
 * réécrite en entier. Une erreur ne s'affiche pas pendant que la saisie est
 * encore incomplète (`startError`, `endError`, `orderError`).
 */
import { computed, nextTick, reactive, ref, watch } from 'vue';
import { parseCalendarDateTimeInTimeZone } from '@actograph/core';
import {
  expandRangeTimeText,
  formatRangeTime,
  isPartialRangeTimeText,
  RANGE_TIME_MASKS,
  readRangeTimeField,
  SHORT_TIME_MASKS,
  shortTimeFormTyped,
  type RangeTimeKind,
  type ShortTimeForm,
} from 'src/pages/userspace/observation/_components/readings-side/range-time-text';

export interface RangeTimeFieldsSource {
  timeKind: RangeTimeKind;
  timeZone: string;
  durationOrigin: Date | null;
  initial?: { start?: Date | null; end?: Date | null } | null;
}

type RangeEdge = 'start' | 'end';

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

  /** Champ en cours de saisie. */
  const active = ref<RangeEdge | null>(null);

  /**
   * Année ou mois seuls reconnus pendant la saisie : ils s'affichent comme tels,
   * sans tirets, jusqu'à ce qu'on quitte le champ. Changer de masque une seule
   * fois, la saisie étant à la fin, garde le curseur à sa place.
   */
  const shortForm = reactive<Record<RangeEdge, ShortTimeForm | null>>({ start: null, end: null });
  const watchShortForm = (edge: RangeEdge, text: () => string) => watch(text, (now, before) => {
    if (active.value === edge) shortForm[edge] ??= shortTimeFormTyped(now, before, source.timeKind);
  }, { flush: 'sync' });
  watchShortForm('start', () => fields.startText);
  watchShortForm('end', () => fields.endText);
  const maskOf = (edge: RangeEdge) => {
    const form = shortForm[edge];
    return form ? SHORT_TIME_MASKS[form] : RANGE_TIME_MASKS[source.timeKind];
  };
  const startMask = computed(() => maskOf('start'));
  const endMask = computed(() => maskOf('end'));
  const startFill = computed(() => (shortForm.start ? false : '_'));
  const endFill = computed(() => (shortForm.end ? false : '_'));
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
  const normalize = (edge: RangeEdge) => {
    const expanded = edge === 'start' ? startText.value : endText.value;
    const value = edge === 'start' ? start.value : end.value;
    if (!value) return;
    if (edge === 'start') fields.startText = expanded;
    else fields.endText = expanded;
  };
  const enter = (edge: RangeEdge) => { active.value = edge; };
  const leave = (edge: RangeEdge) => {
    if (active.value === edge) active.value = null;
    if (!shortForm[edge]) return normalize(edge);
    // Le masque court tronquerait la date entière : le champ change d'abord de masque.
    shortForm[edge] = null;
    void nextTick(() => normalize(edge));
  };

  const startInvalid = computed(() => fields.startText !== '' && !start.value);
  const endInvalid = computed(() => !isBlank(fields.endText) && !end.value);
  const endBeforeStart = computed(() =>
    !!start.value && !!end.value && end.value.getTime() <= start.value.getTime());
  /** Saisie incomplète dans le champ actif : l'utilisateur n'a pas fini, rien n'est encore faux. */
  const typing = computed(() => active.value !== null && isPartialRangeTimeText(
    active.value === 'start' ? fields.startText : fields.endText, source.timeKind));
  const startError = computed(() => startInvalid.value && !(typing.value && active.value === 'start'));
  const endError = computed(() => endInvalid.value && !(typing.value && active.value === 'end'));
  const orderError = computed(() => endBeforeStart.value && !typing.value);
  /** Début lisible, fin vide ou lisible et après le début. */
  const timesValid = computed(() => !!start.value && !endInvalid.value && !endBeforeStart.value);

  return {
    fields, startMask, endMask, startFill, endFill, start, end, timesValid, enter, leave,
    startError, endError, orderError,
  };
};
