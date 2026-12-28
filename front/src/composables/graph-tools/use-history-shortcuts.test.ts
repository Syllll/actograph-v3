/**
 * @jest-environment jsdom
 * @jest-environment-options {"customExportConditions":["node","node-addons"]}
 */
import { mount } from '@vue/test-utils';
import { defineComponent, h, ref } from 'vue';
import { holdEditorOpen, isEditorOpen, trackOpenEditor } from 'src/utils/open-editors';
import { useHistoryShortcuts } from './use-history-shortcuts';

const mockHistory = { canUndo: ref(true), canRedo: ref(true), undo: jest.fn(), redo: jest.fn() };
jest.mock('./use-graph-history', () => ({ useGraphHistory: () => mockHistory }));

const screen = () => mount(defineComponent({
  setup() {
    useHistoryShortcuts();
    return () => h('div', [
      h('input'), h('div', { contenteditable: 'true' }, [h('b')]), h('div', { class: 'q-dialog' }, [h('button')]),
      h('div', { class: 'q-dialog' }, [h('div', { 'data-graph-companion': '' }, [h('button', { id: 'liste' }), h('textarea')])]),
    ]);
  },
}), { attachTo: document.body });
const press = (key: string, init: KeyboardEventInit = { ctrlKey: true }, target: EventTarget = document.body) => {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init });
  target.dispatchEvent(event);
  return event.defaultPrevented;
};

let wrapper: ReturnType<typeof screen>;
beforeEach(() => {
  jest.clearAllMocks();
  mockHistory.canUndo.value = true;
  wrapper = screen();
});
afterEach(() => { if (wrapper.exists()) wrapper.unmount(); });

it.each([
  ['z', { ctrlKey: true }, 'undo'],
  ['z', { metaKey: true }, 'undo'],
  ['Z', { ctrlKey: true, shiftKey: true }, 'redo'],
  ['y', { ctrlKey: true }, 'redo'],
] as const)('%s %j : %s', (key, init, action) => {
  expect(press(key, init)).toBe(true);
  expect(mockHistory[action]).toHaveBeenCalledTimes(1);
});

it('rien à annuler : rien n’est demandé', () => {
  mockHistory.canUndo.value = false;
  press('z');
  press('z', {});
  expect(mockHistory.undo).not.toHaveBeenCalled();
});

it.each(['input', 'b', '.q-dialog button'])('touche venue de « %s » : laissée à l’élément', (selector) => {
  expect(press('z', undefined, wrapper.get(selector).element)).toBe(false);
  expect(mockHistory.undo).not.toHaveBeenCalled();
});

it('dans la liste des annotations : les boutons laissent annuler, les champs gardent la touche', () => {
  expect(press('z', undefined, wrapper.get('textarea').element)).toBe(false);
  expect(press('z', undefined, wrapper.get('#liste').element)).toBe(true);
  expect(mockHistory.undo).toHaveBeenCalledTimes(1);
});

it('éditeur ouvert : sans effet, même si la touche vient de la page', () => {
  const release = holdEditorOpen();
  const other = holdEditorOpen();
  expect(press('z')).toBe(false);
  release();
  release();
  press('z');
  expect(mockHistory.undo).not.toHaveBeenCalled();
  other();
  press('z');
  expect(mockHistory.undo).toHaveBeenCalledTimes(1);
});

it('éditeur démonté encore ouvert : il ne bloque plus les raccourcis', () => {
  const editor = mount(defineComponent({
    setup() {
      trackOpenEditor(() => true);
      return () => h('div');
    },
  }));
  expect(isEditorOpen()).toBe(true);
  editor.unmount();
  expect(isEditorOpen()).toBe(false);
});

it('hors de l’écran du graphe : sans effet', () => {
  wrapper.unmount();
  expect(press('z')).toBe(false);
  expect(mockHistory.undo).not.toHaveBeenCalled();
});
