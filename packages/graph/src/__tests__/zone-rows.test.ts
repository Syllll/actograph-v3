// Pixi lit l'agent utilisateur à l'import, y compris sous Node.
if (typeof navigator === 'undefined') {
  Object.defineProperty(globalThis, 'navigator', { value: { userAgent: 'Node.js' }, configurable: true });
}

// La triangulation ne sert qu'au rendu GPU, absent ici.
jest.mock(require.resolve('earcut', { paths: [require.resolve('pixi.js')] }), () => ({ __esModule: true, default: () => [] }));

import { DisplayModeEnum, type CoveredRow, type ResolvedAnnotation, type ZoneShape } from '@actograph/core';
import { AnnotateTool } from '../annotations/AnnotateTool';
import { AnnotationOverlay } from '../annotations/AnnotationOverlay';
import type { ZoneLayout } from '../annotations/annotation-layout';
import { categoriesBetween, extentOfRows, moveRows, resizeRows } from '../annotations/zone-rows';
import { buildPlotRows } from '../interaction/plot-rows';
import type { PlotRow, ToolPointer } from '../interaction/types';
import { fakeHost, zone } from './annotation-test.helpers';

const line = (observableName: string, top: number) => ({ observableName, top, bottom: top + 20 });
/** Lieu (trois lignes), Outil en frise, Posture (deux lignes). */
const ROWS: PlotRow[] = [
  { categoryId: 'lieu', top: 60, bottom: 120, lines: [line('Salon', 60), line('Cuisine', 80), line('Cour', 100)] },
  { categoryId: 'outil', top: 140, bottom: 170, lines: [] },
  { categoryId: 'posture', top: 190, bottom: 230, lines: [line('Assis', 190), line('Debout', 210)] },
];
const LIEU = { categoryId: 'lieu' };
const OUTIL = { categoryId: 'outil' };
const POSTURE = { categoryId: 'posture' };
const COUR = { categoryId: 'lieu', observableName: 'Cour' };
const ASSIS = { categoryId: 'posture', observableName: 'Assis' };

describe('lignes couvertes', () => {
  it('va de la plus haute à la plus basse, quel que soit l’ordre, et passe sur ce qui les sépare', () => {
    expect(extentOfRows(ROWS, [ASSIS, COUR])).toEqual({ top: 100, bottom: 210 });
    expect(extentOfRows(ROWS, [LIEU])).toEqual({ top: 60, bottom: 120 });
  });

  it('ignore une catégorie qui n’est pas affichée ; sans aucune, pas d’étendue', () => {
    expect(extentOfRows(ROWS.slice(1), [LIEU, POSTURE])).toEqual({ top: 190, bottom: 230 });
    expect(extentOfRows(ROWS, [{ categoryId: 'masquee' }])).toBeNull();
  });

  it('un observable d’une frise vaut tout son bandeau', () => {
    expect(extentOfRows(ROWS, [{ categoryId: 'outil', observableName: 'Pince' }])).toEqual({ top: 140, bottom: 170 });
  });

  it('prend les catégories entières traversées', () => {
    expect(categoriesBetween(ROWS, 150, 90)).toEqual([LIEU, OUTIL]);
    expect(categoriesBetween(ROWS, 125, 135)).toEqual([]);
  });

  it('un bord va à la limite la plus proche, sans croiser l’autre', () => {
    const extent = { top: 60, bottom: 120 };
    const to = (edge: 'top' | 'bottom', y: number) => resizeRows(ROWS, [LIEU], extent, edge, y);
    expect(to('bottom', 200)).toEqual([LIEU, OUTIL, ASSIS]);
    expect(to('bottom', 1000)).toEqual([LIEU, OUTIL, POSTURE]);
    expect(to('bottom', -50)).toEqual([{ categoryId: 'lieu', observableName: 'Salon' }]);
    expect(to('top', 98)).toEqual([COUR]);
    expect(to('top', 1000)).toEqual([COUR]);
    expect(resizeRows([], [LIEU], extent, 'top', 0)).toBeNull();
  });

  it('garde une catégorie couverte mais masquée, et part de la hauteur affichée sans lignes', () => {
    const masquee = { categoryId: 'masquee' };
    expect(resizeRows(ROWS, [LIEU, masquee], { top: 60, bottom: 120 }, 'bottom', 170)).toEqual([LIEU, OUTIL, masquee]);
    expect(resizeRows(ROWS, [], { top: 142, bottom: 165 }, 'bottom', 229)).toEqual([OUTIL, POSTURE]);
  });

  it('sans changer de lignes à l’écran, la zone garde les siennes telles quelles', () => {
    const extent = { top: 60, bottom: 230 };
    const covered = [LIEU, { categoryId: 'masquee' }, POSTURE];
    expect(moveRows(ROWS, covered, 4)).toEqual(covered);
    expect(resizeRows(ROWS, covered, extent, 'bottom', 226)).toEqual(covered);
    expect(moveRows(ROWS, [LIEU, { categoryId: 'masquee' }], 70)).toEqual([OUTIL, { categoryId: 'masquee' }]);
    const pince = { categoryId: 'outil', observableName: 'Pince' };
    expect(moveRows(ROWS, [pince], 5)).toEqual([pince]);
    expect(resizeRows(ROWS, [pince], { top: 140, bottom: 170 }, 'bottom', 210)).toEqual([pince, ASSIS]);
  });

  it('se déplace par catégories entières, sinon par lignes, sans sortir', () => {
    expect(moveRows(ROWS, [LIEU], 20)).toEqual([LIEU]);
    expect(moveRows(ROWS, [LIEU], 70)).toEqual([OUTIL]);
    expect(moveRows(ROWS, [LIEU, OUTIL], 500)).toEqual([OUTIL, POSTURE]);
    expect(moveRows(ROWS, [COUR], -21)).toEqual([{ categoryId: 'lieu', observableName: 'Cuisine' }]);
    expect(moveRows(ROWS, [COUR], 500)).toEqual([{ categoryId: 'posture', observableName: 'Debout' }]);
  });
});

it('buildPlotRows partage la catégorie à mi-chemin entre les lignes, sans fin d’état ni titre', () => {
  const y: Record<string, number> = { B: 30, A: 10 };
  const ctx = {
    readingsPerCategory: [{ category: { id: 'c', children: [{ name: 'B' }, { name: 'A' }, { name: 'Z' }] }, readings: [] }],
    getYPos: (_id: string, name: string) => y[name] ?? -1,
  } as unknown as Parameters<typeof buildPlotRows>[0];
  const rows = buildPlotRows(ctx, [
    { kind: 'group-title', top: -20, height: 10, displayMode: null },
    { kind: 'category', categoryId: 'c', top: -5, height: 50, displayMode: DisplayModeEnum.Normal },
    { kind: 'category', categoryId: 'f', top: 60, height: 40, displayMode: DisplayModeEnum.Frieze },
  ]);
  expect(rows).toEqual([
    {
      categoryId: 'c', top: -5, bottom: 45,
      lines: [{ observableName: 'A', top: -5, bottom: 20 }, { observableName: 'B', top: 20, bottom: 45 }],
    },
    { categoryId: 'f', top: 60, bottom: 100, lines: [] },
  ]);
});

const pointer = (x: number, y: number): ToolPointer =>
  ({ pointerId: 1, pointerType: 'mouse', x, y, clientX: x, clientY: y, button: 0 });

function setup(items: ResolvedAnnotation[] = [], rows = ROWS) {
  const host = fakeHost({
    getPlotRows: () => rows,
    getRowAnchor: (id) => {
      const row = rows.find(({ categoryId }) => categoryId === id);
      return row ? { y: (row.top + row.bottom) / 2, top: row.top, bottom: row.bottom, displayMode: DisplayModeEnum.Normal } : null;
    },
  });
  const overlay = new AnnotationOverlay(host);
  overlay.update({ items });
  const tool = new AnnotateTool(host, overlay);
  const drag = (from: [number, number], to: [number, number] = from) => {
    tool.onPointerDown(pointer(...from));
    tool.onPointerMove(pointer(...to));
    tool.onPointerUp(pointer(...to));
    const [event, payload] = (host.emit as jest.Mock).mock.calls.at(-1) ?? [];
    return { event, ...(payload as { patch?: Record<string, unknown> }) } as Record<string, unknown> & { patch?: object };
  };
  return { host, overlay, tool, drag };
}

/** De x 200 à 400. */
const long = (extra: Partial<ResolvedAnnotation> = {}) => zone({ atMs: 1000, toMs: 3000, text: '', ...extra });
const SHAPES: ZoneShape[] = ['band', 'arrow', 'span'];

describe('zone à la hauteur de ses lignes', () => {
  it.each(SHAPES)('%s : prend toute la hauteur couverte', (shape) => {
    const { overlay } = setup([long({ shape, rows: [LIEU, POSTURE] })]);
    expect(overlay.getLayout('z')).toMatchObject({ kind: 'zone', shape, rect: { left: 200, right: 400, top: 60, bottom: 230 } });
  });

  it('un texte court tient dans une flèche étroite, un long passe à côté', () => {
    const at = (text: string, toMs: number, rows?: CoveredRow[]) => {
      const layout = setup([zone({ shape: 'arrow', atMs: 1000, toMs, text, rows, yRatio: 0.5 })]).overlay.getLayout('z') as ZoneLayout;
      return layout.textRect!.right <= layout.rect.right;
    };
    expect([at('ess', 1700), at('ess', 1700, [LIEU])]).toEqual([true, true]);
    const LONG = 'Une explication vraiment trop longue pour elle';
    expect([at(LONG, 1700), at(LONG, 1700, [LIEU])]).toEqual([false, false]);
  });

  it('un mot court tient dans une flèche haute et très étroite, jusque dans sa pointe', () => {
    // 40 px de large, dont 24 de pointe ; le texte en prend 18.
    const { overlay } = setup([long({ shape: 'arrow', rows: [LIEU], toMs: 1400, text: 'ess' })]);
    const { rect, textRect } = overlay.getLayout('z') as ZoneLayout;
    expect(textRect!.left).toBeGreaterThan(rect.left);
    expect(textRect!.right).toBeLessThan(rect.right);
  });

  it('une flèche finie au bord du tracé garde sa pointe, coupée plus loin elle la perd', () => {
    // Le tracé finit à x = 500, soit 4 000 ms.
    const endX = (toMs: number) => (setup([long({ shape: 'arrow', toMs })]).overlay.getLayout('z') as ZoneLayout).endX;
    expect([endX(4002), endX(4100)]).toEqual([500, null]);
  });

  it.each(SHAPES)('%s : le bord du bas s’étend sur d’autres catégories, un coin change aussi la durée', (shape) => {
    const item = long({ shape, rows: [LIEU] });
    expect(setup([item]).drag([300, 120], [300, 168])).toMatchObject({ event: 'annotationChange', patch: { rows: [LIEU, OUTIL] } });
    expect(setup([item]).drag([400, 120], [450, 228]).patch).toEqual({ toMs: 3500, rows: [LIEU, OUTIL, POSTURE] });
    expect(setup([item]).drag([200, 60], [180, 101]).patch).toEqual({ atMs: 800, rows: [COUR] });
  });

  it('un bord droit ou gauche ne change pas la hauteur', () => {
    expect(setup([long({ rows: [LIEU] })]).drag([400, 90], [450, 200]).patch).toEqual({ toMs: 3500 });
  });

  it('une bande sur tout le tracé se réduit à des lignes', () => {
    expect(setup([long()]).drag([300, 350], [300, 175]).patch).toEqual({ rows: [LIEU, OUTIL] });
  });

  it('une flèche à hauteur libre prend celle des lignes par son bord', () => {
    // 29 px de haut autour de y = 90.
    const item = long({ shape: 'arrow', categoryId: 'lieu', text: 'a', offset: { dx: 0, dy: 0 } });
    const { overlay, drag } = setup([item]);
    const { top, bottom } = (overlay.getLayout('z') as ZoneLayout).rect;
    expect([top > 60, bottom < 120]).toEqual([true, true]);
    expect(drag([350, bottom], [350, 230]).patch).toEqual({
      rows: [{ categoryId: 'lieu', observableName: 'Cuisine' }, COUR, OUTIL, POSTURE],
    });
  });

  it('par son texte, elle change de lignes ; seule une flèche peut quitter le tracé', () => {
    const at = (shape: ZoneShape) => {
      const { overlay, drag } = setup([long({ shape, rows: [LIEU], text: 'abc' })]);
      const text = (overlay.getLayout('z') as ZoneLayout).textRect!;
      const from: [number, number] = [(text.left + text.right) / 2, (text.top + text.bottom) / 2];
      return (dx: number, dy: number) => drag(from, [from[0] + dx, from[1] + dy]).patch;
    };
    for (const shape of SHAPES) expect(at(shape)(30, 78)).toEqual({ atMs: 1300, toMs: 3300, rows: [OUTIL] });
    expect(at('arrow')(0, 300)).toEqual({
      rows: null, categoryId: null, observableName: null, yRatio: 1, offset: { dx: 0, dy: 40 },
    });
    expect(at('band')(0, 300)).toEqual({ rows: [POSTURE] });
  });

  it('une flèche à hauteur libre se déplace et s’ouvre par tout son corps', () => {
    const free = long({ shape: 'span', categoryId: 'lieu', offset: { dx: 0, dy: 0 }, text: 'Pause' });
    const { overlay, drag } = setup([free]);
    const { top } = (overlay.getLayout('z') as ZoneLayout).rect;
    expect(drag([300, top + 3])).toMatchObject({ event: 'annotationTap', id: 'z' });
    expect(drag([300, top + 3], [340, top + 5]).patch).toEqual({ atMs: 1400, toMs: 3400, offset: { dx: 0, dy: 2 } });
  });

  it('prise par un texte écrit sous le tracé, une zone garde ses lignes', () => {
    const { overlay, drag } = setup([long({ shape: 'span', rows: [POSTURE], text: 'Pause' })]);
    const text = (overlay.getLayout('z') as ZoneLayout).textRect!;
    expect(drag([300, text.bottom - 1], [340, text.bottom + 1]).patch).toEqual({ atMs: 1400, toMs: 3400 });
  });

  it('un toucher sur le bord haut ou bas pose une bulle ; un coin ouvre la zone', () => {
    const { drag } = setup([long({ rows: [LIEU] })]);
    expect(drag([300, 119])).toMatchObject({ event: 'annotationCreate', kind: 'note' });
    expect(drag([399, 119])).toMatchObject({ event: 'annotationTap', id: 'z' });
  });

  it('reste affichée quand une catégorie couverte est masquée', () => {
    const { overlay } = setup([long({ rows: [LIEU, POSTURE] })], ROWS.slice(1));
    expect(overlay.getLayout('z')).toMatchObject({ rect: { top: 190, bottom: 230 } });
  });
});

describe('tracer une zone sur plusieurs catégories', () => {
  const draw = (shape: ZoneShape, from: [number, number], to: [number, number]) => {
    const { tool, drag } = setup();
    tool.setKind('zone', { shape });
    const { event: _event, client: _client, kind: _kind, atMs: _at, toMs: _to, ...height } = drag(from, to);
    return height;
  };

  it('couvre les catégories entières traversées, vers le haut comme vers le bas', () => {
    for (const shape of SHAPES) {
      expect(draw(shape, [200, 90], [300, 200])).toEqual({ rows: [LIEU, OUTIL, POSTURE] });
      expect(draw(shape, [200, 150], [300, 115])).toEqual({ rows: [LIEU, OUTIL] });
    }
  });

  it('sur une seule catégorie : sa hauteur, sauf la double flèche, un simple trait', () => {
    expect(draw('band', [200, 90], [300, 90])).toEqual({ rows: [LIEU] });
    expect(draw('arrow', [200, 70], [300, 110])).toEqual({ rows: [LIEU] });
    expect(draw('span', [200, 70], [300, 70])).toEqual({ categoryId: 'lieu', offset: { dx: 0, dy: -20 } });
  });

  it('commencée hors du tracé, une flèche garde sa hauteur libre', () => {
    expect(draw('arrow', [200, 380], [300, 200])).toEqual({ yRatio: 1, offset: { dx: 0, dy: 30 } });
  });
});

it('un doigt posé sans appui maintenu ne change rien', () => {
  const { host, tool } = setup([long({ rows: [LIEU] })]);
  const touch = (x: number, y: number): ToolPointer => ({ ...pointer(x, y), pointerType: 'touch' });
  expect(tool.onPointerDown(touch(300, 120))).toBe(false);
  tool.onPointerMove(touch(300, 200));
  tool.onPointerUp(touch(300, 200));
  expect(host.emit).not.toHaveBeenCalled();
});
