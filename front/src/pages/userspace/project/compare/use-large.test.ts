/**
 * @jest-environment jsdom
 * @jest-environment-options {"customExportConditions":["node","node-addons"]}
 */
import { flushPromises, mount } from '@vue/test-utils';
import { defineComponent, ref } from 'vue';
import { useLarge } from './use-large';

const Page = defineComponent({
  setup() {
    const root = ref<HTMLElement>(),
      button = ref<HTMLElement>();
    return { root, button, ...useLarge(root, () => button.value) };
  },
  template:
    '<div><nav /><section ref="root"><button ref="button" @click="setLarge(!large)" /></section></div>',
});
const escape = () =>
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));

it('covers the page until Escape, which first closes what is open above', async () => {
  const w = mount(Page, { attachTo: document.body });
  const nav = w.get('nav').element as HTMLElement;
  await w.get('button').trigger('click');
  await flushPromises();
  expect(w.vm.large).toBe(true);
  expect(nav.inert).toBe(true);
  const menu = document.body.appendChild(document.createElement('div'));
  menu.className = 'q-menu';
  escape();
  expect(w.vm.large).toBe(true);
  menu.remove();
  escape();
  await flushPromises();
  expect(w.vm.large).toBe(false);
  expect(nav.inert).toBe(false);
  expect(document.activeElement).toBe(w.get('button').element);
  w.unmount();
});
it('leaves nothing behind when the page is left', async () => {
  const w = mount(Page, { attachTo: document.body });
  const nav = w.get('nav').element as HTMLElement;
  await w.get('button').trigger('click');
  await flushPromises();
  w.unmount();
  expect(nav.inert).toBe(false);
});
