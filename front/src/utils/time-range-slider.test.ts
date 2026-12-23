/**
 * @jest-environment jsdom
 * @jest-environment-options {"customExportConditions":["node","node-addons"]}
 */
import { mount } from '@vue/test-utils';
import { nextTick } from 'vue';
import TimeRangeSlider from '../pages/userspace/analyse/_components/graph/TimeRangeSlider.vue';
import { mergedRangeBubbleLabel, shouldMergeRangeBubbles } from './graph-time-range';

jest.mock('vue-i18n', () => ({ useI18n: () => ({ t: (key: string) => key }) }));

const DAY = 24 * 60 * 60 * 1000;
const DATA = {
  startMs: Date.parse('2024-01-01T00:00:00.000Z'),
  endMs: Date.parse('2024-01-11T00:00:00.000Z'),
};

const stubs = {
  TimeRangeTrack: {
    name: 'TimeRangeTrack',
    props: ['modelValue', 'disable', 'startLabel', 'endLabel', 'mergeLabels', 'mergedLabel'],
    emits: ['update:modelValue', 'change'],
    template: '<div data-range :data-min="modelValue.min" :data-max="modelValue.max" :data-merge="String(mergeLabels)" :data-merged="mergedLabel" />',
  },
  QInput: {
    name: 'QInput',
    props: ['modelValue', 'error', 'disable', 'label', 'placeholder'],
    emits: ['update:modelValue', 'blur', 'focus', 'keyup'],
    template: '<input :value="modelValue" :data-error="error" @input="$emit(\'update:modelValue\', $event.target.value)" @focus="$emit(\'focus\')" @blur="$emit(\'blur\')" @keyup="$emit(\'keyup\', $event)" />',
  },
  QTooltip: { name: 'QTooltip', template: '<span />' },
  QBtn: {
    name: 'QBtn',
    props: ['disable', 'label'],
    emits: ['click'],
    template: '<button :disabled="disable" @click="$emit(\'click\')">{{ label }}</button>',
  },
};

function mountSlider(props: Record<string, unknown> = {}) {
  return mount(TimeRangeSlider, {
    props: { dataBounds: DATA, modelValue: null, mode: 'calendar', timeZone: 'UTC', ...props },
    global: { mocks: { $t: (key: string) => key }, stubs },
  });
}

describe('TimeRangeSlider', () => {
  it('affiche toute la chronique sans plage et désactive « Tout afficher »', () => {
    const wrapper = mountSlider();
    const range = wrapper.find('[data-range]');
    expect(range.attributes('data-min')).toBe('0');
    expect(range.attributes('data-max')).toBe('1000');
    expect((wrapper.find('[data-test="time-range-start"]').element as HTMLInputElement).value)
      .toBe('01/01/2024 00:00:00');
    expect(wrapper.find('[data-test="time-range-show-all"]').attributes('disabled')).toBeDefined();
    expect(wrapper.attributes('aria-label')).toBe('graphUi.timeRange.groupLabel');
  });

  it('émet un aperçu pendant le glissement et valide à la fin', async () => {
    const wrapper = mountSlider();
    const range = wrapper.findComponent({ name: 'TimeRangeTrack' });
    range.vm.$emit('update:modelValue', { min: 200, max: 500 });
    await nextTick();
    expect(wrapper.emitted('update:modelValue')?.[0]?.[0]).toEqual({
      startMs: DATA.startMs + 2 * DAY, endMs: DATA.startMs + 5 * DAY,
    });
    expect(wrapper.emitted('change')).toBeUndefined();
    range.vm.$emit('change', { min: 300, max: 600 });
    await nextTick();
    expect(wrapper.emitted('change')?.[0]?.[0]).toEqual({
      startMs: DATA.startMs + 3 * DAY, endMs: DATA.startMs + 6 * DAY,
    });
  });

  it('applique une date saisie dans « Au » et signale une saisie invalide', async () => {
    const wrapper = mountSlider();
    const end = wrapper.find('[data-test="time-range-end"]');
    await end.trigger('focus');
    await end.setValue('05/01/2024');
    await end.trigger('blur');
    expect(wrapper.emitted('change')?.[0]?.[0]).toEqual({
      startMs: DATA.startMs, endMs: Date.parse('2024-01-05T23:59:59.999Z'),
    });

    await end.trigger('focus');
    await end.setValue('pas une date');
    await end.trigger('blur');
    expect(wrapper.emitted('change')).toHaveLength(1);
    expect(end.attributes('data-error')).toBe('true');
    expect(wrapper.find('[data-test="time-range-end-error"]').text()).toBe('graphUi.timeRange.errorFormat');

    // Date lisible mais avant le début de la chronique.
    await end.setValue('01/06/2020');
    await end.trigger('blur');
    expect(wrapper.emitted('change')).toHaveLength(1);
    expect(wrapper.find('[data-test="time-range-end-error"]').text()).toBe('graphUi.timeRange.errorOutside');
  });

  it('accepte une année ou un mois seuls dans « Du » et « Au »', async () => {
    const wrapper = mountSlider({ dataBounds: {
      startMs: Date.parse('1650-01-01T00:00:00.000Z'), endMs: Date.parse('2024-06-01T00:00:00.000Z'),
    } });
    const start = wrapper.find('[data-test="time-range-start"]');
    await start.trigger('focus');
    await start.setValue('1789');
    await start.trigger('blur');
    const end = wrapper.find('[data-test="time-range-end"]');
    await end.trigger('focus');
    await end.setValue('07/1789');
    await end.trigger('blur');
    expect((wrapper.emitted('change')!.at(-1)![0] as { endMs: number }).endMs)
      .toBe(Date.parse('1789-07-31T23:59:59.999Z'));
    expect((wrapper.emitted('change')![0]![0] as { startMs: number }).startMs)
      .toBe(Date.parse('1789-01-01T00:00:00.000Z'));
  });

  it('une date validée par Entrée reste posée quand on quitte le champ', async () => {
    const wrapper = mountSlider({ 'onUpdate:modelValue': (modelValue: { startMs: number; endMs: number } | null) => wrapper.setProps({ modelValue }) });
    const start = wrapper.find('[data-test="time-range-start"]');
    await start.trigger('focus');
    await start.setValue('03/01/2024');
    await start.trigger('keyup', { key: 'Enter' });
    await nextTick();
    expect(wrapper.emitted('change')).toHaveLength(1);
    // Le champ reprend le libellé de la plage appliquée, pas l'ancien.
    expect((start.element as HTMLInputElement).value).toBe('03/01/2024 00:00:00');
    await start.trigger('blur');
    const end = wrapper.find('[data-test="time-range-end"]');
    await end.trigger('focus');
    await end.setValue('05/01/2024');
    await end.trigger('keyup', { key: 'Enter' });
    await nextTick();
    await end.trigger('blur');
    expect(wrapper.emitted('change')).toHaveLength(2);
    expect(wrapper.emitted('change')!.at(-1)![0]).toEqual({
      startMs: Date.parse('2024-01-03T00:00:00.000Z'), endMs: Date.parse('2024-01-05T23:59:59.999Z'),
    });
  });

  it('un champ quitté sur une saisie invalide reprend la valeur affichée dès que la plage change', async () => {
    const wrapper = mountSlider({ 'onUpdate:modelValue': (modelValue: { startMs: number; endMs: number } | null) => wrapper.setProps({ modelValue }) });
    const end = wrapper.find('[data-test="time-range-end"]');
    await end.trigger('focus');
    await end.setValue('pas une date');
    await end.trigger('blur');
    expect((end.element as HTMLInputElement).value).toBe('pas une date');
    expect(wrapper.find('[data-test="time-range-end-error"]').exists()).toBe(true);
    wrapper.findComponent({ name: 'TimeRangeTrack' }).vm.$emit('change', { min: 0, max: 500 });
    await nextTick();
    await nextTick();
    expect((end.element as HTMLInputElement).value).toBe('06/01/2024 00:00:00');
    expect(wrapper.find('[data-test="time-range-end-error"]').exists()).toBe(false);
  });

  it('plage de moins d’une minute : champs et bulles à la milliseconde, saisie à la milliseconde acceptée', async () => {
    const start = DATA.startMs + 3 * DAY + 5 * 3_600_000;
    const wrapper = mountSlider({
      modelValue: { startMs: start + 250, endMs: start + 1750 },
      'onUpdate:modelValue': (modelValue: { startMs: number; endMs: number } | null) => wrapper.setProps({ modelValue }),
    });
    const from = wrapper.find('[data-test="time-range-start"]');
    const to = wrapper.find('[data-test="time-range-end"]');
    expect((from.element as HTMLInputElement).value).toBe('04/01/2024 05:00:00.250');
    expect((to.element as HTMLInputElement).value).toBe('04/01/2024 05:00:01.750');
    expect(wrapper.findComponent({ name: 'TimeRangeTrack' }).props('startLabel')).toBe('04/01/2024 05:00:00.250');
    await to.trigger('focus');
    await to.setValue('04/01/2024 05:00:00.900');
    await to.trigger('blur');
    expect(wrapper.emitted('change')!.at(-1)![0]).toEqual({ startMs: start + 250, endMs: start + 900 });
    // Plage plus longue : retour à la seconde.
    await wrapper.setProps({ modelValue: { startMs: start, endMs: start + 3_600_000 } });
    await nextTick();
    expect((from.element as HTMLInputElement).value).toBe('04/01/2024 05:00:00');
  });

  it('« Élargir » triple la plage autour de son centre, puis revient à toute la chronique', async () => {
    const wrapper = mountSlider({
      modelValue: { startMs: DATA.startMs + 4 * DAY, endMs: DATA.startMs + 5 * DAY },
      'onUpdate:modelValue': (modelValue: { startMs: number; endMs: number } | null) => wrapper.setProps({ modelValue }),
    });
    const widen = wrapper.find('[data-test="time-range-widen"]');
    expect(widen.attributes('disabled')).toBeUndefined();
    await widen.trigger('click');
    expect(wrapper.emitted('change')!.at(-1)![0]).toEqual({ startMs: DATA.startMs + 3 * DAY, endMs: DATA.startMs + 6 * DAY });
    await nextTick();
    await widen.trigger('click');
    expect(wrapper.emitted('change')!.at(-1)![0]).toEqual({ startMs: DATA.startMs, endMs: DATA.startMs + 9 * DAY });
    await nextTick();
    await widen.trigger('click');
    expect(wrapper.emitted('change')!.at(-1)![0]).toBeNull();
    await nextTick();
    expect(wrapper.find('[data-test="time-range-widen"]').attributes('disabled')).toBeDefined();
  });

  it('ignore un champ quitté sans modification', async () => {
    const wrapper = mountSlider({ modelValue: { startMs: DATA.startMs + DAY, endMs: DATA.startMs + 2 * DAY } });
    const start = wrapper.find('[data-test="time-range-start"]');
    await start.trigger('focus');
    await start.trigger('blur');
    expect(wrapper.emitted('change')).toBeUndefined();
  });

  it('revient à toute la chronique avec « Tout afficher »', async () => {
    const wrapper = mountSlider({ modelValue: { startMs: DATA.startMs + DAY, endMs: DATA.startMs + 2 * DAY } });
    const range = wrapper.find('[data-range]');
    expect(range.attributes('data-min')).toBe('100');
    const button = wrapper.find('[data-test="time-range-show-all"]');
    expect(button.attributes('disabled')).toBeUndefined();
    await button.trigger('click');
    expect(wrapper.emitted('change')?.[0]?.[0]).toBeNull();
  });

  it('resserre la piste au relâchement, jamais pendant le glissement', async () => {
    const wrapper = mountSlider({ 'onUpdate:modelValue': (modelValue: { startMs: number; endMs: number } | null) => wrapper.setProps({ modelValue }) });
    const range = wrapper.findComponent({ name: 'TimeRangeTrack' });
    range.vm.$emit('update:modelValue', { min: 500, max: 550 });
    await nextTick();
    expect(wrapper.find('[data-range]').attributes('data-min')).toBe('500');
    expect(wrapper.find('[data-test="time-range-overview"]').exists()).toBe(false);
    range.vm.$emit('change', { min: 500, max: 550 });
    await nextTick();
    await nextTick();
    // 12 h choisies : la piste couvre 36 h, la plage en occupe le tiers central.
    expect(Number(wrapper.find('[data-range]').attributes('data-min'))).toBeCloseTo(1000 / 3, 0);
    expect(wrapper.find('[data-test="time-range-overview"]').exists()).toBe(true);
    range.vm.$emit('change', { min: 400, max: 500 });
    await nextTick();
    const last = wrapper.emitted('change')!.at(-1)![0] as { startMs: number; endMs: number };
    expect(last.endMs - last.startMs).toBe(DAY * 0.15);
    await wrapper.find('[data-test="time-range-show-all"]').trigger('click');
    await nextTick();
    expect(wrapper.find('[data-test="time-range-overview"]').exists()).toBe(false);
  });

  it('se désactive sans bornes de données', () => {
    const wrapper = mountSlider({ dataBounds: null });
    expect(wrapper.find('[data-test="time-range-show-all"]').attributes('disabled')).toBeDefined();
  });
});

describe('bulles de la réglette', () => {
  it('fusionne les deux bulles quand les poignées sont proches', () => {
    const labels = { startLabel: '03/01/2024', endLabel: '04/01/2024' };
    expect(shouldMergeRangeBubbles({ positions: { min: 300, max: 320 }, trackWidthPx: 600, ...labels })).toBe(true);
    expect(shouldMergeRangeBubbles({ positions: { min: 100, max: 900 }, trackWidthPx: 600, ...labels })).toBe(false);
    expect(shouldMergeRangeBubbles({ positions: { min: 300, max: 320 }, trackWidthPx: 0, ...labels })).toBe(false);
    expect(mergedRangeBubbleLabel('03/01/2024', '04/01/2024')).toBe('03/01/2024 – 04/01/2024');
    expect(mergedRangeBubbleLabel('03/01/2024', '03/01/2024')).toBe('03/01/2024');
  });

  it('remplace les bulles de la piste par une bulle unique', async () => {
    const wrapper = mountSlider({ modelValue: { startMs: DATA.startMs + 2 * DAY, endMs: DATA.startMs + 2 * DAY + DAY / 10 } });
    const track = wrapper.find('.time-range-track-wrapper').element as HTMLElement;
    Object.defineProperty(track, 'clientWidth', { value: 600, configurable: true });
    wrapper.findComponent({ name: 'TimeRangeTrack' }).vm.$emit('update:modelValue', { min: 200, max: 210 });
    await nextTick();
    await nextTick();
    expect(wrapper.find('[data-range]').attributes('data-merge')).toBe('true');
    expect(wrapper.find('[data-range]').attributes('data-merged')).toContain(' – ');
  });
});
