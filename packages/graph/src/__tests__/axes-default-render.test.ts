// Pixi checks the user agent on import, including under Node 20.
if (typeof navigator === 'undefined') {
  Object.defineProperty(globalThis, 'navigator', { value: { userAgent: 'Node.js' }, configurable: true });
}

jest.mock(require.resolve('earcut', { paths: [require.resolve('pixi.js')] }), () => ({ __esModule: true, default: () => [] }));

import type { Application } from 'pixi.js';
import {
  DisplayModeEnum,
  ObservationModeEnum,
  ProtocolItemActionEnum,
  ProtocolItemTypeEnum,
  ReadingTypeEnum,
  type IObservation,
  type IProtocolItem,
} from '@actograph/core';
import { xAxis } from '../pixi-app/axis/x-axis';
import { YAxis } from '../pixi-app/axis/y-axis';
import * as safeGraphics from '../utils/safe-graphics.utils';

/**
 * Rendu des axes d'une chronique sans aucune option (non-régression) :
 * positions et longueurs des graduations, écart des libellés, avec et sans
 * étirement. Toute option ajoutée ensuite doit laisser ces valeurs intactes.
 */

const SCREEN = { width: 800, height: 600 };

function observable(name: string): IProtocolItem {
  return { id: `obs-${name}`, name, type: ProtocolItemTypeEnum.Observable };
}

/** Protocole inventé : deux catégories normales et une frise. */
const items: IProtocolItem[] = [
  { id: 'a', name: 'Activité', type: ProtocolItemTypeEnum.Category, action: ProtocolItemActionEnum.Continuous,
    children: [observable('Marche'), observable('Repos')] },
  { id: 'b', name: 'Lieu', type: ProtocolItemTypeEnum.Category, action: ProtocolItemActionEnum.Continuous,
    graphPreferences: { displayMode: DisplayModeEnum.Frieze }, children: [observable('Dedans')] },
  { id: 'c', name: 'Geste', type: ProtocolItemTypeEnum.Category, action: ProtocolItemActionEnum.Discrete,
    children: [observable('Salut')] },
];

/** Chronique inventée : 06:00 → 09:00, en mode calendrier. */
const observation = {
  id: 1,
  name: 'Chronique de test',
  mode: ObservationModeEnum.Calendar,
  readings: [
    { type: ReadingTypeEnum.START, dateTime: new Date('2024-01-01T06:00:00Z'), name: 'start' },
    { type: ReadingTypeEnum.DATA, dateTime: new Date('2024-01-01T07:00:00Z'), name: 'Marche' },
    { type: ReadingTypeEnum.STOP, dateTime: new Date('2024-01-01T09:00:00Z'), name: 'stop' },
  ],
} as IObservation;

type Line = [number, number, number, number];

function render(stretch: { x: number; y: number }) {
  const lines: Line[] = [];
  const spy = jest.spyOn(safeGraphics, 'safeStrokeLine').mockImplementation((_graphic, x1, y1, x2, y2) => {
    lines.push([x1, y1, x2, y2].map((value) => Math.round(value * 1000) / 1000) as Line);
    return true;
  });
  const app = { screen: SCREEN } as Application;
  const y = new YAxis(app);
  y.setAxisStretch(stretch);
  y.setProtocol({ items });
  y.beginPaint();
  y.draw();
  y.commitPaint();
  const yLines = lines.splice(0);
  const x = new xAxis(app, y);
  x.setAxisStretch(stretch);
  x.setData(observation);
  x.beginPaint();
  x.draw();
  x.commitPaint();
  const xLines = lines.splice(0);
  spy.mockRestore();
  const round = (value: number) => Math.round(value * 1000) / 1000;
  return {
    yStart: y.getAxisStart(),
    yEnd: y.getAxisEnd(),
    yTicks: yLines,
    yLabels: y.getLabelDescriptors().map((d) => [d.text, round(d.worldX), round(d.worldY)]),
    xTicks: xLines,
    // Texte des heures selon le fuseau du poste : seules les positions comptent.
    xLabels: x.getLabelDescriptors().filter((d) => d.kind === 'x-tick').map((d) => [round(d.worldX), round(d.worldY)]),
  };
}

const X_TICKS = [80, 183.333, 286.667, 390, 493.333, 596.667, 700];
/** Toutes les 10 min sur 3 h : 19 graduations de 80 à 700. */
const X_TICKS_STRETCHED = Array.from({ length: 19 }, (_, index) => Math.round((80 + index * 620 / 18) * 1000) / 1000);

describe('axes d’une chronique sans option', () => {
  it('sans étirement : graduations de 5 px de part et d’axe, frise 3 px, libellés à 8 px', () => {
    expect(render({ x: 1, y: 1 })).toEqual({
      yStart: { x: 80, y: 195 },
      yEnd: { x: 80, y: 20 },
      yTicks: [[75, 165, 85, 165], [77, 130, 83, 130], [75, 65, 85, 65], [75, 35, 85, 35]],
      yLabels: [['Salut', 72, 165], ['Lieu', 72, 130], ['Repos', 72, 65], ['Marche', 72, 35]],
      xTicks: X_TICKS.map((x) => [x, 190, x, 200]),
      xLabels: X_TICKS.map((x) => [x, 203]),
    });
  });

  it('avec étirement : longueurs et écarts compensés, graduations plus fines sur le temps étiré', () => {
    // Étirement x 2 (temps), y 4 (catégories) : en coordonnées monde, une
    // graduation Y mesure 5 / 2 et une graduation X 5 / 4 ; les libellés
    // restent à 8 px de l'axe à l'écran. L'axe du temps, deux fois plus long
    // à l'écran, passe de 30 à 10 min : les graduations de 30 min ne bougent pas.
    const stretched = render({ x: 2, y: 4 });
    for (const x of X_TICKS) expect(stretched.xLabels).toContainEqual([x, 167]);
    expect(stretched).toEqual({
      yStart: { x: 80, y: 165 },
      yEnd: { x: 80, y: 20 },
      yTicks: [[77.5, 135, 82.5, 135], [78.5, 115, 81.5, 115], [77.5, 65, 82.5, 65], [77.5, 35, 82.5, 35]],
      yLabels: [['Salut', 76, 135], ['Lieu', 76, 115], ['Repos', 76, 65], ['Marche', 76, 35]],
      xTicks: X_TICKS_STRETCHED.map((x) => [x, 163.75, x, 166.25]),
      xLabels: X_TICKS_STRETCHED.map((x) => [x, 167]),
    });
  });
});
