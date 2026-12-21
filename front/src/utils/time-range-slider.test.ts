/**
 * @jest-environment jsdom
 * @jest-environment-options {"customExportConditions":["node","node-addons"]}
 */
import { mount } from '@vue/test-utils';
import { nextTick } from 'vue';
import TimeRangeSlider from '../pages/userspace/analyse/_components/graph/TimeRangeSlider.vue';

jest.mock('vue-i18n', () => ({ useI18n: () => ({ t: (key: string) => key }) }));

const DAY = 24 * 60 * 60 * 1000;
const DATA = {
  startMs: Date.parse('2024-01-01T00:00:00.000Z'),
  endMs: Date.parse('2024-01-11T00:00:00.000Z'),
};

const stubs = {
  QRange: {
    name: 'QRange',
    props: ['modelValue', 'disable', 'leftLabelValue', 'rightLabelValue', 'ariaLabel'],
    emits: ['update:modelValue', 'change'],
    template: '<div data-range :data-min="modelValue.min" :data-max="modelValue.max" />',
  },
  QInput: {
    name: 'QInput',
    props: ['modelValue', 'error', 'disable', 'label', 'placeholder'],
    emits: ['update:modelValue', 'blur', 'focus', 'keyup'],
    template: '<input :value="modelValue" :data-error="error" @input="$emit(\'update:modelValue\', $event.target.value)" @focus="$emit(\'focus\')" @blur="$emit(\'blur\')" />',
  },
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
    const range = wrapper.findComponent({ name: 'QRange' });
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

  it('se désactive sans bornes de données', () => {
    const wrapper = mountSlider({ dataBounds: null });
    expect(wrapper.find('[data-test="time-range-show-all"]').attributes('disabled')).toBeDefined();
  });
});
