/**
 * @jest-environment jsdom
 * @jest-environment-options {"customExportConditions":["node","node-addons"]}
 */
import { mount } from '@vue/test-utils';
import { nextTick } from 'vue';
import TimeRangeTrack from '../pages/userspace/analyse/_components/graph/TimeRangeTrack.vue';
import {
  moveTrackPositions,
  resolveTrackGrab,
  stepTrackPositions,
  trackKeyDelta,
} from './time-range-track';

describe('piste de la réglette : ce qu’un appui saisit', () => {
  // Poignées à 300 et 700 px, rayon de saisie 12 px.
  const grab = (pointerPx: number, startPx = 300, endPx = 700) => resolveTrackGrab(pointerPx, startPx, endPx, 12);

  it('la poignée sous le pointeur, en gardant l’écart de saisie', () => {
    expect(grab(308)).toEqual({ grab: 'start', offsetPx: 8, jump: false });
    expect(grab(692)).toEqual({ grab: 'end', offsetPx: -8, jump: false });
  });

  it('la fenêtre entre les poignées, la poignée la plus proche en dehors', () => {
    expect(grab(500)).toEqual({ grab: 'window', offsetPx: 200, jump: false });
    expect(grab(100)).toEqual({ grab: 'start', offsetPx: 0, jump: true });
    expect(grab(900)).toEqual({ grab: 'end', offsetPx: 0, jump: true });
  });

  it('poignées proches : la plus proche ; confondues : le sens du geste décidera', () => {
    expect(grab(304, 300, 320).grab).toBe('start');
    expect(grab(316, 300, 320).grab).toBe('end');
    expect(grab(301, 300, 302).grab).toBe('undecided');
  });
});

describe('piste de la réglette : déplacements', () => {
  const initial = { min: 300, max: 700 };

  it('une poignée bouge seule et bute contre l’autre, sans la croiser', () => {
    expect(moveTrackPositions('start', 100, initial, 1000, 1000, 1)).toEqual({ min: 100, max: 700 });
    expect(moveTrackPositions('start', 950, initial, 1000, 1000, 1)).toEqual({ min: 699, max: 700 });
    expect(moveTrackPositions('end', 100, initial, 1000, 1000, 1)).toEqual({ min: 300, max: 301 });
    expect(moveTrackPositions('end', 5000, initial, 1000, 1000, 1)).toEqual({ min: 300, max: 1000 });
    expect(moveTrackPositions('start', -400, initial, 1000, 1000, 1)).toEqual({ min: 0, max: 700 });
  });

  it('la fenêtre garde sa largeur et bute contre les bords', () => {
    expect(moveTrackPositions('window', 400, initial, 1000, 1000, 1)).toEqual({ min: 400, max: 800 });
    expect(moveTrackPositions('window', 900, initial, 1000, 1000, 1)).toEqual({ min: 600, max: 1000 });
    expect(moveTrackPositions('window', -50, initial, 1000, 1000, 1)).toEqual({ min: 0, max: 400 });
  });

  it('suit la largeur réelle de la piste', () => {
    expect(moveTrackPositions('start', 50, initial, 500, 1000, 1)).toEqual({ min: 100, max: 700 });
    expect(moveTrackPositions('start', 50, initial, 0, 1000, 1)).toEqual(initial);
  });

  it('clavier : flèches d’un demi pour cent, Page dix fois plus, Début et Fin au bout de la course', () => {
    expect(trackKeyDelta('ArrowRight', 1000)).toBe(5);
    expect(trackKeyDelta('ArrowLeft', 1000)).toBe(-5);
    expect(trackKeyDelta('PageUp', 1000)).toBe(50);
    expect(trackKeyDelta('Home', 1000)).toBe(-1000);
    expect(trackKeyDelta('a', 1000)).toBeNull();
    expect(stepTrackPositions('start', -1000, initial, 1000, 1)).toEqual({ min: 0, max: 700 });
    expect(stepTrackPositions('start', 1000, initial, 1000, 1)).toEqual({ min: 699, max: 700 });
    expect(stepTrackPositions('end', 1000, initial, 1000, 1)).toEqual({ min: 300, max: 1000 });
    expect(stepTrackPositions('window', 5, initial, 1000, 1)).toEqual({ min: 305, max: 705 });
    expect(stepTrackPositions('window', 1000, initial, 1000, 1)).toEqual({ min: 600, max: 1000 });
  });
});

describe('TimeRangeTrack : gestes au pointeur', () => {
  const WIDTH = 1000;

  function mountTrack(modelValue = { min: 300, max: 700 }) {
    const wrapper = mount(TimeRangeTrack, {
      props: { modelValue, max: 1000, startLabel: 'début', endLabel: 'fin' },
      attachTo: document.body,
    });
    const root = wrapper.element as HTMLElement;
    root.getBoundingClientRect = () => ({ left: 0, top: 0, width: WIDTH, height: 32, right: WIDTH, bottom: 32,
      x: 0, y: 0, toJSON: () => ({}) });
    const pointer = (type: string, clientX: number, extra: Record<string, unknown> = {}) => {
      const { button = 0, ...rest } = extra as { button?: number };
      const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientX, button });
      Object.assign(event, { pointerId: 1, pointerType: 'mouse', ...rest });
      root.dispatchEvent(event);
    };
    const updates = () => (wrapper.emitted('update:modelValue') ?? []).map((args) => args[0]);
    const changes = () => (wrapper.emitted('change') ?? []).map((args) => args[0]);
    return { wrapper, root, pointer, updates, changes };
  }

  it('coup sec : la poignée saisie à l’appui le reste, même si le premier déplacement est déjà loin', () => {
    const { pointer, updates, changes } = mountTrack();
    pointer('pointerdown', 702);
    // Premier déplacement reçu à 400 px de là, au milieu de la fenêtre.
    pointer('pointermove', 302);
    pointer('pointerup', 302);
    expect(updates()).toEqual([{ min: 300, max: 301 }]);
    expect(changes()).toEqual([{ min: 300, max: 301 }]);
  });

  it('l’autre borne reste fixe et la poignée ne saute pas sous le pointeur', () => {
    const { pointer, updates } = mountTrack();
    pointer('pointerdown', 308);
    pointer('pointermove', 318);
    pointer('pointermove', 208);
    expect(updates()).toEqual([{ min: 310, max: 700 }, { min: 200, max: 700 }]);
  });

  it('un appui sans déplacement sur une poignée ou la fenêtre ne change rien', () => {
    const { pointer, updates, changes } = mountTrack();
    for (const x of [306, 500, 695]) {
      pointer('pointerdown', x);
      pointer('pointerup', x);
    }
    expect(updates()).toEqual([]);
    expect(changes()).toEqual([]);
  });

  it('la fenêtre glisse en gardant sa durée', () => {
    const { pointer, changes } = mountTrack();
    pointer('pointerdown', 500);
    pointer('pointermove', 560);
    pointer('pointerup', 560);
    expect(changes()).toEqual([{ min: 360, max: 760 }]);
  });

  it('un appui hors de la plage amène la poignée la plus proche sous le pointeur', () => {
    const { pointer, changes } = mountTrack();
    pointer('pointerdown', 100);
    pointer('pointerup', 100);
    expect(changes()).toEqual([{ min: 100, max: 700 }]);
  });

  it('poignées confondues : le sens du premier déplacement choisit la poignée', () => {
    const left = mountTrack({ min: 500, max: 501 });
    left.pointer('pointerdown', 500);
    left.pointer('pointermove', 400);
    left.pointer('pointerup', 400);
    expect(left.changes()).toEqual([{ min: 400, max: 501 }]);
    const right = mountTrack({ min: 500, max: 501 });
    right.pointer('pointerdown', 500);
    right.pointer('pointermove', 600);
    right.pointer('pointerup', 600);
    expect(right.changes()).toEqual([{ min: 500, max: 601 }]);
  });

  it('Échap pendant le geste revient aux positions de départ', () => {
    const { pointer, updates, changes } = mountTrack();
    pointer('pointerdown', 700);
    pointer('pointermove', 400);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(updates().at(-1)).toEqual({ min: 300, max: 700 });
    expect(changes()).toEqual([{ min: 300, max: 700 }]);
    // Le geste est terminé : la souris ne déplace plus rien.
    pointer('pointermove', 200);
    expect(updates()).toHaveLength(2);
  });

  it('relâchement perdu (capture retirée, fenêtre qui perd le focus) : le geste se termine', () => {
    const lost = mountTrack();
    lost.pointer('pointerdown', 700);
    lost.pointer('pointermove', 600);
    lost.pointer('lostpointercapture', 600);
    expect(lost.changes()).toEqual([{ min: 300, max: 600 }]);
    lost.pointer('pointermove', 100);
    expect(lost.updates()).toHaveLength(1);
    const blurred = mountTrack();
    blurred.pointer('pointerdown', 700);
    blurred.pointer('pointermove', 650);
    window.dispatchEvent(new Event('blur'));
    expect(blurred.changes()).toEqual([{ min: 300, max: 650 }]);
  });

  it('ignore le bouton droit, un second pointeur et la piste désactivée', async () => {
    const { wrapper, pointer, updates } = mountTrack();
    pointer('pointerdown', 700, { button: 2 });
    pointer('pointermove', 400);
    expect(updates()).toEqual([]);
    pointer('pointerdown', 700);
    pointer('pointermove', 600, { pointerId: 2 });
    expect(updates()).toEqual([]);
    pointer('pointerup', 700);
    await wrapper.setProps({ disable: true });
    pointer('pointerdown', 700);
    pointer('pointermove', 400);
    expect(updates()).toEqual([]);
  });

  it('geste repris par le navigateur (défilement vertical au doigt) : rien n’est validé', () => {
    const { pointer, updates, changes } = mountTrack();
    pointer('pointerdown', 700, { pointerType: 'touch' });
    pointer('pointermove', 690, { pointerType: 'touch' });
    pointer('pointercancel', 690, { pointerType: 'touch' });
    expect(updates().at(-1)).toEqual({ min: 300, max: 700 });
    expect(changes()).toEqual([{ min: 300, max: 700 }]);
  });

  it('pendant un changement d’échelle, une poignée est saisie là où elle est affichée', () => {
    // Le modèle place déjà la fin à 700, mais elle est encore dessinée à 900.
    const { root, pointer, changes } = mountTrack();
    const end = root.querySelector('[data-grab="end"]') as HTMLElement;
    end.getBoundingClientRect = () => ({ left: 890, top: 0, width: 20, height: 20, right: 910, bottom: 20,
      x: 890, y: 0, toJSON: () => ({}) });
    pointer('pointerdown', 902);
    pointer('pointermove', 802);
    pointer('pointerup', 802);
    // Saisie à 2 px du centre affiché : la poignée repart de là, pas la fenêtre.
    expect(changes()).toEqual([{ min: 300, max: 800 }]);
  });

  it('un clic sur une poignée lui donne le focus : le clavier prend la suite', () => {
    const { root, pointer } = mountTrack();
    pointer('pointerdown', 700);
    pointer('pointerup', 700);
    expect(document.activeElement).toBe(root.querySelector('[data-grab="end"]'));
  });

  it('au doigt, la zone de saisie d’une poignée est plus large', () => {
    const { pointer, changes } = mountTrack();
    pointer('pointerdown', 720, { pointerType: 'touch' });
    pointer('pointermove', 620, { pointerType: 'touch' });
    pointer('pointerup', 620, { pointerType: 'touch' });
    // 20 px à droite de la poignée de fin : c'est elle, avec son écart de saisie.
    expect(changes()).toEqual([{ min: 300, max: 600 }]);
  });
});

describe('TimeRangeTrack : clavier et accessibilité', () => {
  it('chaque poignée est un curseur nommé, avec sa date en clair', () => {
    const wrapper = mount(TimeRangeTrack, {
      props: { modelValue: { min: 250, max: 750 }, max: 1000, startLabel: '01/01/1789', endLabel: '14/07/1789',
        startAria: 'Début', endAria: 'Fin', windowAria: 'Fenêtre' },
    });
    const start = wrapper.find('[data-test="time-range-thumb-start"]');
    expect(start.attributes()).toMatchObject({ role: 'slider', tabindex: '0', 'aria-label': 'Début',
      'aria-valuetext': '01/01/1789', 'aria-valuenow': '25' });
    expect(wrapper.find('[data-test="time-range-thumb-end"]').attributes('aria-valuetext')).toBe('14/07/1789');
    expect(wrapper.find('[data-test="time-range-window"]').attributes('aria-label')).toBe('Fenêtre');
  });

  it('les flèches règlent la poignée, l’aperçu part à l’appui et la validation au relâchement', async () => {
    const wrapper = mount(TimeRangeTrack, { props: { modelValue: { min: 300, max: 700 }, max: 1000 } });
    const end = wrapper.find('[data-test="time-range-thumb-end"]');
    await end.trigger('keydown', { key: 'ArrowLeft' });
    await end.trigger('keydown', { key: 'ArrowLeft' });
    expect(wrapper.emitted('update:modelValue')!.map((args) => args[0])).toEqual([
      { min: 300, max: 695 }, { min: 300, max: 690 }]);
    expect(wrapper.emitted('change')).toBeUndefined();
    await end.trigger('keyup', { key: 'ArrowLeft' });
    expect(wrapper.emitted('change')!.map((args) => args[0])).toEqual([{ min: 300, max: 690 }]);
    // Début sur la poignée de fin écraserait la plage contre l'autre poignée : sans effet.
    await end.trigger('keydown', { key: 'Home' });
    await end.trigger('keyup', { key: 'Home' });
    expect(wrapper.emitted('change')).toHaveLength(1);
    await end.trigger('keydown', { key: 'End' });
    await end.trigger('keyup', { key: 'End' });
    expect(wrapper.emitted('change')!.at(-1)![0]).toEqual({ min: 300, max: 1000 });
  });

  it('la fenêtre se déplace au clavier ; une touche étrangère est laissée au navigateur', async () => {
    const wrapper = mount(TimeRangeTrack, { props: { modelValue: { min: 300, max: 700 }, max: 1000 } });
    const windowBar = wrapper.find('[data-test="time-range-window"]');
    await windowBar.trigger('keydown', { key: 'PageUp' });
    await windowBar.trigger('keyup', { key: 'PageUp' });
    expect(wrapper.emitted('change')![0]![0]).toEqual({ min: 350, max: 750 });
    await windowBar.trigger('keydown', { key: 'Tab' });
    await nextTick();
    expect(wrapper.emitted('update:modelValue')).toHaveLength(1);
  });
});
