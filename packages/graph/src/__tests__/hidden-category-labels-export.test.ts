jest.mock('pixi.js', () => {
  class MockEmitter {
    on() { return this; }
    off() { return this; }
    emit() { return true; }
    removeAllListeners() { return this; }
  }
  return { Application: class {}, Container: class {}, Graphics: class {}, EventEmitter: MockEmitter };
});

import { PixiApp } from '../pixi-app';

type PrepareScene = (mode: 'visible' | 'full' | undefined) => (() => (() => void) | null) | undefined;

/** Libellés de l'axe Y masqués à l'écran : l'export les dessine le temps de la capture. */
describe('PixiApp : export avec hideCategoryLabels', () => {
  function setup(hidden: boolean) {
    const app = new PixiApp();
    let labelsHidden = hidden;
    const yAxis = {
      areLabelsHidden: () => labelsHidden,
      setLabelsHidden: jest.fn((value: boolean) => { labelsHidden = value; }),
    };
    const xAxis = { setTimeRangeSuspended: jest.fn(() => true) };
    Object.assign(app, { yAxis, xAxis });
    const prepare = (app as unknown as { prepareExportScene: PrepareScene }).prepareExportScene.bind(app);
    return { prepare, yAxis, xAxis, labelsHidden: () => labelsHidden };
  }

  it('sans masquage, ne prépare rien de plus que la plage', () => {
    const { prepare, yAxis } = setup(false);
    expect(prepare('visible')).toBeUndefined();
    expect(typeof prepare('full')).toBe('function');
    expect(yAxis.setLabelsHidden).not.toHaveBeenCalled();
  });

  it('avec masquage, rétablit les libellés pour la capture puis les masque de nouveau', () => {
    const { prepare, xAxis, labelsHidden } = setup(true);
    const restore = prepare('full')!();
    expect(labelsHidden()).toBe(false);
    expect(xAxis.setTimeRangeSuspended).toHaveBeenCalledWith(true);
    restore!();
    expect(labelsHidden()).toBe(true);
    expect(xAxis.setTimeRangeSuspended).toHaveBeenLastCalledWith(false);
  });
});
