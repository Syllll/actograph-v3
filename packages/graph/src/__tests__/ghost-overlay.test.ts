// Pixi lit l'agent utilisateur à l'import, y compris sous Node.
if (typeof navigator === 'undefined') {
  Object.defineProperty(globalThis, 'navigator', { value: { userAgent: 'Node.js' }, configurable: true });
}

// La triangulation ne sert qu'au rendu GPU, absent ici.
jest.mock(require.resolve('earcut', { paths: [require.resolve('pixi.js')] }), () => ({ __esModule: true, default: () => [] }));

import {
  DisplayModeEnum,
  ProtocolItemActionEnum,
  ReadingTypeEnum,
  type IReading,
} from '@actograph/core';
import type { GraphContext } from '../engine/GraphContext';
import { GhostOverlay } from '../ghost/GhostOverlay';
import { fakeHost } from './annotation-test.helpers';

const reading = (type: ReadingTypeEnum, name: string, ms: number): IReading =>
  ({ type, name, dateTime: new Date(ms) });

const readings = [
  reading(ReadingTypeEnum.START, '', 0),
  reading(ReadingTypeEnum.DATA, 'On', 1000),
  reading(ReadingTypeEnum.DATA, 'Off', 2000),
  reading(ReadingTypeEnum.STOP, '', 3000),
];

function setup(mode: DisplayModeEnum, extra: {
  action?: ProtocolItemActionEnum;
  visible?: { left: number; right: number };
  hidden?: boolean;
} = {}) {
  const category = {
    id: 'cat',
    name: 'Cat',
    action: extra.action ?? ProtocolItemActionEnum.Continuous,
    ...(extra.hidden ? { graphPreferences: { visible: false } } : {}),
    children: [{ id: 'on', name: 'On' }, { id: 'off', name: 'Off' }],
  };
  const context = {
    readingsPerCategory: [{ category, readings: [] }],
    graphRenderOptions: {},
    getDateTimePos: (date: Date | string) => new Date(date).getTime(),
    getEffectiveDisplayMode: () => mode,
  } as unknown as GraphContext;
  const host = fakeHost({
    getContext: () => context,
    ...(extra.visible ? { getPlotArea: () => ({ ...extra.visible!, top: 50, bottom: 350 }) } : {}),
  });
  return { host, overlay: new GhostOverlay(host) };
}

describe('GhostOverlay', () => {
  it('traits : l’escalier en pointillé, arrêté au STOP', () => {
    const { overlay, host } = setup(DisplayModeEnum.Normal);
    overlay.setReadings(readings);
    expect(overlay.getShapes().lines).toEqual([
      { x1: 200, y1: 100, x2: 300, y2: 100, dashed: true },
      { x1: 300, y1: 100, x2: 300, y2: 130, dashed: true },
      { x1: 300, y1: 130, x2: 400, y2: 130, dashed: true },
    ]);
    expect(host.requestRender).toHaveBeenCalledTimes(1);
    overlay.sync();
    overlay.syncPositions();
    expect(host.requestRender).toHaveBeenCalledTimes(1);
  });

  it('ne reprojette rien tant que la vue ne bouge pas', () => {
    const { overlay, host } = setup(DisplayModeEnum.Normal);
    overlay.setReadings(readings);
    const timeToX = jest.spyOn(host, 'timeToX');
    const revision = host.getRevision();
    jest.spyOn(host, 'getRevision').mockReturnValue(revision);
    overlay.syncPositions();
    expect(timeToX).toHaveBeenCalled();
    timeToX.mockClear();
    overlay.syncPositions();
    expect(timeToX).not.toHaveBeenCalled();
  });

  it('frise : liseré en haut du bandeau et un trait à chaque changement', () => {
    const { overlay } = setup(DisplayModeEnum.Frieze);
    overlay.setReadings(readings);
    const { lines } = overlay.getShapes();
    expect(lines.filter((l) => l.dashed)).toEqual([
      { x1: 200, y1: 80, x2: 300, y2: 80, dashed: true },
      { x1: 300, y1: 80, x2: 400, y2: 80, dashed: true },
    ]);
    expect(lines.filter((l) => !l.dashed).map((l) => [l.x1, l.y1, l.y2])).toEqual([
      [200, 80, 87], [300, 80, 87], [400, 80, 87],
    ]);
  });

  it('événements : un cercle chacun', () => {
    const { overlay } = setup(DisplayModeEnum.Normal, { action: ProtocolItemActionEnum.Discrete });
    overlay.setReadings(readings);
    expect(overlay.getShapes()).toEqual({ lines: [], circles: [{ x: 200, y: 100 }, { x: 300, y: 130 }] });
  });

  it('coupe à la plage visible', () => {
    const { overlay } = setup(DisplayModeEnum.Normal, { visible: { left: 250, right: 350 } });
    overlay.setReadings(readings);
    expect(overlay.getShapes().lines.map((l) => [l.x1, l.x2])).toEqual([[250, 300], [300, 300], [300, 350]]);
  });

  it.each([DisplayModeEnum.Background, DisplayModeEnum.VerticalLine])('rien en mode %s', (mode) => {
    const { overlay } = setup(mode);
    overlay.setReadings(readings);
    expect(overlay.getShapes()).toEqual({ lines: [], circles: [] });
  });

  it('rien pour une catégorie masquée, ni après setReadings(null)', () => {
    const hidden = setup(DisplayModeEnum.Normal, { hidden: true }).overlay;
    hidden.setReadings(readings);
    expect(hidden.getShapes().lines).toEqual([]);

    const { overlay } = setup(DisplayModeEnum.Normal);
    overlay.setReadings(readings);
    overlay.setReadings(null);
    expect(overlay.getShapes()).toEqual({ lines: [], circles: [] });
  });
});
