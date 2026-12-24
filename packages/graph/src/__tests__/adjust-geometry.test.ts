// Pixi lit l'agent utilisateur à l'import, y compris sous Node.
if (typeof navigator === 'undefined') {
  Object.defineProperty(globalThis, 'navigator', { value: { userAgent: 'Node.js' }, configurable: true });
}

// La triangulation ne sert qu'au rendu GPU, absent ici.
jest.mock(require.resolve('earcut', { paths: [require.resolve('pixi.js')] }), () => ({ __esModule: true, default: () => [] }));

import type { AdjustTargets } from '../interaction/types';
import { buildAdjustScene, hitAdjustScene } from '../adjust/adjust-geometry';
import { buildPreview, collectTouched, computePreviewShapes } from '../adjust/adjust-preview';
import { adjustHost, mark, sampleTargets, segment } from './adjust-test.helpers';

const MOUSE = { radius: 4.5, minFreeWidth: 8, openEndMs: null };
const TOUCH = { radius: 22, minFreeWidth: 20, openEndMs: null };

const sceneOf = (targets: Partial<AdjustTargets>, options: { radius: number; minFreeWidth: number; openEndMs: number | null } = MOUSE) =>
  buildAdjustScene({ marks: [], segments: [], categories: [], ...targets }, adjustHost(), options);
const places = (marks: AdjustTargets['marks']) =>
  sceneOf({ marks }).marks.map(({ mark: { id }, x, y, shape }) => [id, x, y, shape]);

describe('position des marques', () => {
  it('en traits : au milieu du trait vertical, sinon sur la ligne', () => {
    expect(places([
      mark(),
      mark({ id: 'debut', previousObservableName: null, atMs: 500 }),
      mark({ id: 'fin', kind: 'end', previousObservableName: null, atMs: 1800 }),
    ])).toEqual([
      ['m1', 200, 115, 'handle'], ['debut', 150, 130, 'handle'], ['fin', 280, 130, 'handle'],
    ]);
  });

  it('en frise, en trait vertical et pour un événement', () => {
    expect(places([
      mark({ id: 'f', categoryId: 'frise', observableName: 'f2', previousObservableName: 'f1' }),
      mark({ id: 'v', kind: 'event', categoryId: 'trait', observableName: 'Sonnerie', previousObservableName: null }),
      mark({ id: 'e', kind: 'event', categoryId: 'appel', observableName: 'Appel', previousObservableName: null }),
    ])).toEqual([['f', 200, 220, 'handle'], ['v', 200, 63, 'handle'], ['e', 200, 300, 'event']]);
  });

  it('aucune cible en arrière-plan, masquée ou hors du tracé', () => {
    expect(places([
      mark({ categoryId: 'fond', observableName: 'Jour', previousObservableName: null }),
      mark({ categoryId: 'masquee' }),
      mark({ atMs: -10 }),
      mark({ atMs: 4010 }),
    ])).toEqual([]);
    expect(buildAdjustScene(sampleTargets(), adjustHost({ getPlotArea: () => null }), MOUSE).marks).toEqual([]);
  });

  it('une cible hors de la période affichée ne coûte aucune lecture de ligne', () => {
    const host = adjustHost();
    buildAdjustScene(sampleTargets({
      marks: [mark({ atMs: -10 }), mark({ atMs: 9000 })],
      segments: [segment({ startMs: 5000, endMs: 6000 })],
    }), host, MOUSE);
    expect(host.getRowAnchor).not.toHaveBeenCalled();
  });

  it('une fin au même instant que le changement suivant s’efface devant lui', () => {
    const scene = sceneOf({
      marks: [
        mark({ id: 'fin', kind: 'end' }), mark(),
        mark({ id: 'ailleurs', kind: 'end', categoryId: 'frise', observableName: 'f1' }),
      ],
    });
    expect(scene.marks.map((placed) => placed.mark.id)).toEqual(['m1', 'ailleurs']);
    expect(scene.disabled.size).toBe(0);
  });
});

describe('cibles saisissables', () => {
  it('les zones ne se touchent jamais : deux cibles proches sont désactivées toutes les deux', () => {
    const marks = [mark(), mark({ id: 'm2', atMs: 1400 }), mark({ id: 'm3', atMs: 3000 })];
    expect([...sceneOf({ marks }).disabled]).toEqual([]);
    expect([...sceneOf({ marks }, TOUCH).disabled]).toEqual(['m1', 'm2']);
  });

  it('un segment se saisit si sa largeur libre dépasse le minimum', () => {
    const offered = (endMs: number, options = MOUSE, extra = {}) => sceneOf({
      marks: [mark(), mark({ id: 'm2', atMs: endMs })],
      segments: [segment({ endMs, ...extra })],
    }, options).segments[0]!.offered;
    // Largeur libre : 17 px entre les zones, 8 au moins.
    expect(offered(1170)).toBe(false);
    expect(offered(1180)).toBe(true);
    expect(offered(1640, TOUCH)).toBe(false);
    expect(offered(1650, TOUCH)).toBe(true);
    expect(offered(1800, MOUSE, { minDeltaMs: 0, maxDeltaMs: 0 })).toBe(false);
  });

  it('la largeur libre est coupée à la zone du tracé, et un état ouvert va jusqu’à son dessin', () => {
    const [cut] = sceneOf({ segments: [segment({ startMs: -5000, endMs: 70 })] }).segments;
    expect(cut).toMatchObject({ left: 100, right: 107, offered: false });
    const open = [segment({ endMs: null, endMarkId: null })];
    expect(sceneOf({ segments: open }).segments).toEqual([]);
    expect(sceneOf({ segments: open }, { ...MOUSE, openEndMs: 3000 }).segments[0]).toMatchObject({ left: 200, right: 400 });
  });

  it('priorité : cible offerte, cible désactivée, puis corps de segment', () => {
    const scene = sceneOf(sampleTargets());
    const at = (x: number, y: number, radius = 4.5, row: Parameters<typeof hitAdjustScene>[4] = null) => {
      const hit = hitAdjustScene(scene, x, y, radius, row);
      return hit && [hit.kind, hit.kind === 'segment' ? hit.placed.segment.id : hit.placed.mark.id];
    };
    expect(at(203, 120)).toEqual(['mark', 'm1']);
    expect(at(250, 133)).toEqual(['segment', 's1']);
    expect(at(250, 137)).toBeNull();
    expect(at(150, 205)).toEqual(['segment', 'f1']);
    // Au doigt : le trait à portée, sauf si le doigt est sur une autre ligne.
    expect(at(250, 112, 22)).toEqual(['segment', 's1']);
    expect(at(250, 112, 22, { categoryId: 'lieu', observableName: 'Cuisine' })).toBeNull();
  });
});

describe('aperçu', () => {
  const targets = sampleTargets();
  const shapesOf = (
    subject: Parameters<typeof collectTouched>[1],
    edit: Parameters<typeof buildPreview>[1],
    host = adjustHost(),
  ) => computePreviewShapes(buildPreview(collectTouched(targets, subject), edit, null), host);

  it('changement en traits : les deux états et le trait vertical, l’ancien tracé masqué', () => {
    const { lines, masks } = shapesOf({ kind: 'mark', mark: targets.marks[0]! }, { moved: new Map([['m1', 1500]]) });
    expect(lines.map(({ x1, y1, x2, y2 }) => [x1, y1, x2, y2])).toEqual([
      [100, 100, 250, 100], [250, 130, 300, 130], [250, 100, 250, 130],
    ]);
    expect(masks).toEqual([
      { left: 199, right: 251, top: 128, bottom: 132 },
      { left: 198, right: 202, top: 99, bottom: 131 },
    ]);
  });

  it('segment déplacé : ses deux voisins suivent', () => {
    const { lines } = shapesOf({ kind: 'segment', segment: targets.segments[1]! },
      { moved: new Map([['m1', 1200], ['m2', 2200]]) });
    expect(lines.map(({ x1, y1, x2, y2 }) => [x1, y1, x2, y2])).toEqual([
      [100, 100, 220, 100], [220, 130, 320, 130], [220, 100, 220, 130],
      [320, 160, 500, 160], [320, 130, 320, 160],
    ]);
  });

  it('changement de ligne : le segment et ses traits verticaux, les poignées suivent', () => {
    const touched = collectTouched(targets, { kind: 'segment', segment: targets.segments[1]! });
    const preview = buildPreview(touched, { moved: new Map(), observable: { segmentId: 's1', name: 'Terrasse' } }, null);
    expect(preview.marks).toMatchObject([
      { id: 'm1', observableName: 'Terrasse' }, { id: 'm2', previousObservableName: 'Terrasse' },
    ]);
    const { lines, masks } = computePreviewShapes(preview, adjustHost());
    expect(lines).toContainEqual(expect.objectContaining({ x1: 200, y1: 160, x2: 300, y2: 160 }));
    expect(masks).toContainEqual({ left: 199, right: 301, top: 128, bottom: 132 });
  });

  it('frise : les deux blocs ; repli sans forme pour un motif et un trait vertical', () => {
    const subject = { kind: 'mark' as const, mark: targets.marks[2]! };
    const edit = { moved: new Map([['f', 2000]]) };
    expect(shapesOf(subject, edit).blocks).toEqual([
      { left: 100, right: 300, top: 200, bottom: 240, color: '#000000' },
      { left: 300, right: 500, top: 200, bottom: 240, color: '#000000' },
    ]);
    const nothing = { masks: [], lines: [], blocks: [], dots: [] };
    expect(shapesOf(subject, edit, adjustHost({ getSeriesStyle: () => ({ width: 2, solid: false }) }))).toEqual(nothing);
    const ring = mark({ id: 'v', kind: 'event', categoryId: 'trait', observableName: 'Sonnerie' });
    expect(shapesOf({ kind: 'mark', mark: ring }, { moved: new Map([['v', 2000]]) })).toEqual(nothing);
  });

  it('événement : l’ancien point masqué, le nouveau dessiné', () => {
    const shapes = shapesOf({ kind: 'mark', mark: targets.marks[3]! }, { moved: new Map([['e', 3000]]) });
    expect(shapes.dots).toEqual([{ x: 400, y: 300, radius: 1, color: '#000000' }]);
    expect(shapes.masks).toEqual([{ left: 348, right: 352, top: 298, bottom: 302 }]);
  });
});
