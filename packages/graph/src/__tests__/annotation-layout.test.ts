// Pixi lit l'agent utilisateur à l'import, y compris sous Node.
if (typeof navigator === 'undefined') {
  Object.defineProperty(globalThis, 'navigator', { value: { userAgent: 'Node.js' }, configurable: true });
}

// La triangulation ne sert qu'au rendu GPU, absent ici.
jest.mock(require.resolve('earcut', { paths: [require.resolve('pixi.js')] }), () => ({ __esModule: true, default: () => [] }));

import {
  applyAnnotationPatch,
  hitTestAnnotations,
  layoutAnnotations,
  type EpisodeLayout,
  type LayoutEnvironment,
  type NoteLayout,
  type ZoneLayout,
} from '../annotations/annotation-layout';
import { EPISODE_SHAPES, ZONE_SHAPES, paintOf } from '../annotations/annotation-shapes';
import { AnnotationTextCache, truncateText, wrapText } from '../annotations/annotation-text';
import { PLOT_ROWS, ROWS, note, zone } from './annotation-test.helpers';

const measure = (text: string) => text.length * 6;

/** Les bords d'une zone, sinon la partie touchée. */
const edgesOr = (hit: ReturnType<typeof hitTestAnnotations>) => hit?.edges ?? hit?.part ?? null;

function env(extra: Partial<LayoutEnvironment> = {}): LayoutEnvironment {
  return {
    plot: { left: 100, right: 500, top: 50, bottom: 350 },
    frame: { width: 520, height: 400 },
    fontSize: 10,
    timeToX: (ms) => 100 + ms / 10,
    getRowAnchor: (id, name) => ROWS[name ? `${id}:${name}` : id] ?? null,
    getPlotRows: () => PLOT_ROWS,
    texts: new AnnotationTextCache(measure),
    collapsible: true,
    openedId: null,
    ...extra,
  };
}

describe('disposition des notes', () => {
  it('ancre la pointe sur la ligne et pose la bulle au décalage, avec une flèche depuis son bord', () => {
    const [layout] = layoutAnnotations([note()], env()) as NoteLayout[];
    expect(layout!.tip).toEqual({ x: 200, y: 100 });
    const bubble = layout!.bubble!;
    expect([(bubble.left + bubble.right) / 2, (bubble.top + bubble.bottom) / 2]).toEqual([280, 160]);
    expect(layout!.arrow).toEqual({ from: { x: bubble.left, y: bubble.top }, to: { x: 200, y: 100 } });
  });

  it('ramène la bulle dans le cadre sans changer la donnée', () => {
    const item = note({ offset: { dx: 900, dy: -900 } });
    const [layout] = layoutAnnotations([item], env()) as NoteLayout[];
    expect(layout!.bubble!.right).toBe(520);
    expect(layout!.bubble!.top).toBe(0);
    expect(item.offset).toEqual({ dx: 900, dy: -900 });
  });

  it('n’a pas de flèche quand la bulle couvre la pointe', () => {
    const [layout] = layoutAnnotations([note({ offset: { dx: 0, dy: 0 } })], env()) as NoteLayout[];
    expect(layout!.arrow).toBeNull();
  });

  it('sans ligne, place la pointe à la hauteur relative', () => {
    const item = note({ categoryId: undefined, observableName: undefined, yRatio: 0.5 });
    const [layout] = layoutAnnotations([item], env()) as NoteLayout[];
    expect(layout!.tip.y).toBe(200);
  });

  it('ignore une ligne non affichée et une pointe hors du tracé', () => {
    const items = [note({ categoryId: 'masquee' }), note({ id: 'loin', atMs: 9000 })];
    expect(layoutAnnotations(items, env())).toEqual([]);
  });

  it('replie une infobulle sauf ouverte, export ou graphe non interactif', () => {
    const item = note({ show: 'hover' });
    const at = (extra: Partial<LayoutEnvironment>) => layoutAnnotations([item], env(extra))[0] as NoteLayout;
    expect([at({}).pin, at({}).bubble]).toEqual([true, null]);
    expect([at({ openedId: 'n' }).pin, at({ openedId: 'n' }).bubble !== null]).toEqual([true, true]);
    expect([at({ collapsible: false }).pin, at({ collapsible: false }).bubble !== null]).toEqual([false, true]);
  });
});

describe('disposition des zones', () => {
  it('coupe au tracé et ne garde que les vrais bords', () => {
    const [layout] = layoutAnnotations([zone({ atMs: -500 })], env()) as ZoneLayout[];
    expect(layout!.rect).toEqual({ left: 100, top: 50, right: 350, bottom: 350 });
    expect([layout!.startX, layout!.endX]).toEqual([null, 350]);
  });

  it('respecte les retours saisis, renvoie par mots et adapte le titre au zoom', () => {
    const item = zone({ text: 'zone verticale\r\nessai' });
    const texts = new AnnotationTextCache(measure);
    const at = (scale: number) => layoutAnnotations([item], env({ texts, timeToX: (ms) => 100 + ms * scale }))[0] as ZoneLayout;
    const wide = at(0.1);
    expect(wide.lines).toEqual(['zone verticale', 'essai']);
    const narrow = at(0.07);
    expect(narrow.lines).toEqual(['zone', 'verticale', 'essai']);
    expect(narrow.textRect!.bottom - narrow.textRect!.top).toBe(39);
    expect(hitTestAnnotations([narrow], narrow.textRect!.left + 5, narrow.textRect!.bottom - 2, 10)?.part)
      .toBe('zone-label');
    // Trop étroite même pour un mot : le titre déborde. Presque invisible : il disparaît.
    expect(at(0.01).lines).toEqual(['zone verticale', 'essai']);
    expect(at(0.005).textRect).toBeNull();
  });

  it('ne coupe pas un mot dans une bande étroite : le titre déborde jusqu’à la zone suivante', () => {
    const narrow = zone({ text: 'Réunion', atMs: 1000, toMs: 1300 });
    const at = (...others: ReturnType<typeof zone>[]) => layoutAnnotations([narrow, ...others], env())[0] as ZoneLayout;
    const alone = at();
    expect(alone.lines).toEqual(['Réunion']);
    expect(alone.textRect!.left).toBe(alone.rect.left + 4);
    expect(alone.textRect!.right).toBeGreaterThan(alone.rect.right);
    // La zone suivante commence juste après : le titre ne la couvre pas.
    const near = at(zone({ id: 'z2', atMs: 1300, toMs: 1600 }));
    expect([near.lines, near.vertical, alone.vertical]).toEqual([['Réunion'], true, false]);
    expect(near.textRect!.left).toBeGreaterThanOrEqual(near.rect.left);
    expect(near.textRect!.right).toBeLessThanOrEqual(near.rect.right);
    expect(near.textRect!.bottom - near.textRect!.top).toBeGreaterThan(near.textRect!.right - near.textRect!.left);
    // Une zone placée plus bas ne gêne pas ; une zone un peu plus loin non plus.
    const top = zone({ text: 'Réunion', atMs: 1000, toMs: 1300, rows: [{ categoryId: 'cat', observableName: 'On' }] });
    const below = zone({ id: 'z2', atMs: 1300, toMs: 1600, rows: [{ categoryId: 'cat', observableName: 'Off' }] });
    expect((layoutAnnotations([top, below], env())[0] as ZoneLayout).lines).toEqual(['Réunion']);
    expect(at(zone({ id: 'z2', atMs: 2000, toMs: 2300 })).lines).toEqual(['Réunion']);
    // Ni la largeur ni la hauteur ne suffisent : le début du texte, jamais des mots hachés.
    const low = [{ ...top, text: 'Consultation' }, zone({ id: 'z2', atMs: 1300, toMs: 1600, rows: top.rows })];
    expect((layoutAnnotations(low, env())[0] as ZoneLayout).lines).toEqual([expect.stringMatching(/^[^…]+…$/)]);
    // Début hors champ : rien ne déborde d'une bande qui sort de l'écran.
    const leaving = layoutAnnotations([{ ...narrow, atMs: -500, toMs: 300 }], env())[0] as ZoneLayout;
    expect(leaving.textRect!.right).toBeLessThanOrEqual(leaving.rect.right);
  });

  it('ne tronque qu’à la dernière ligne disponible dans la catégorie', () => {
    const item = zone({ rows: [{ categoryId: 'cat' }], text: 'Un\nDeux\nTrois\nQuatre\nCinq' });
    const [layout] = layoutAnnotations([item], env()) as ZoneLayout[];
    expect(layout!.lines).toEqual(['Un', 'Deux', 'Trois', 'Quatre…']);
    expect(layout!.textRect!.bottom).toBeLessThanOrEqual(layout!.rect.bottom);
  });

  it.each([2500, 5000])('dessine le corps sur les lignes entières, même si la fin est hors champ (%i)', (toMs) => {
    const item = zone({ shape: 'arrow', rows: [{ categoryId: 'cat' }], text: 'ess\népisode', toMs });
    const layout = layoutAnnotations([item], env())[0] as ZoneLayout;
    const graphics = { poly: jest.fn().mockReturnThis(), fill: jest.fn().mockReturnThis(), stroke: jest.fn() };
    ZONE_SHAPES.arrow(graphics as never, layout, { paint: paintOf(layout), highlighted: false });
    const outline: number[] = graphics.poly.mock.calls[0][0];
    const ys = outline.filter((_, i) => i % 2 === 1);
    expect(ys).toEqual(toMs === 2500 ? [80, 80, 74, 110, 146, 140, 140] : [80, 80, 140, 140]);
    expect(layout.lines).toEqual(['ess', 'épisode']);
    expect(layout.textRect!.right).toBeLessThan(layout.rect.right);
  });

  it('est absente hors champ ou sur une catégorie non affichée', () => {
    const items = [zone({ atMs: 6000, toMs: 7000 }), zone({ rows: [{ categoryId: 'masquee' }] })];
    expect(layoutAnnotations(items, env())).toEqual([]);
  });

  it('passe sous les notes', () => {
    expect(layoutAnnotations([note(), zone()], env()).map((l) => l.id)).toEqual(['z', 'n']);
  });
});

describe('disposition des flèches et doubles flèches', () => {
  const LONG = 'Une explication assez longue';
  const episode = (extra: Parameters<typeof zone>[0] = {}) =>
    layoutAnnotations([zone({ shape: 'arrow', ...extra })], env())[0] as EpisodeLayout;
  /** Nombre de points du contour, ou de traits de la double flèche. */
  const drawn = (layout: EpisodeLayout) => {
    let count = 0;
    const graphics = {
      poly: (points: number[]) => { count = points.length / 2; return graphics; },
      moveTo: () => graphics,
      lineTo: () => { count += 1; return graphics; },
      fill: () => graphics,
      stroke: () => graphics,
    };
    EPISODE_SHAPES[layout.shape](graphics as never, layout, { paint: paintOf(layout), highlighted: false });
    return count;
  };

  it('écrit le texte dans une flèche assez large', () => {
    const layout = episode({ toMs: 3500, text: LONG });
    const { rect, textRect } = layout;
    expect(layout.textAside).toBe(false);
    expect(textRect!.left).toBeGreaterThanOrEqual(rect.left);
    expect(textRect!.right).toBeLessThanOrEqual(rect.right - 14);
    expect(textRect!.top).toBeGreaterThanOrEqual(rect.top);
    expect(textRect!.bottom).toBeLessThanOrEqual(rect.bottom);
  });

  it('l’écrit à droite d’une flèche étroite, à gauche près du bord du cadre', () => {
    const after = episode({ toMs: 2000, text: LONG });
    expect([after.textAside, after.textRect!.left > after.rect.right]).toEqual([true, true]);
    const before = episode({ atMs: 3800, toMs: 4000, text: LONG });
    expect(before.textRect!.right).toBeLessThan(before.rect.left);
  });

  it('écrit le texte sous la double flèche, au-dessus en bas du cadre', () => {
    const below = episode({ shape: 'span', yRatio: 0.5 });
    expect(below.textRect!.top).toBe(below.rect.bottom);
    const above = episode({ shape: 'span', yRatio: 1, offset: { dx: 0, dy: 100 } });
    expect(above.rect.bottom).toBe(400);
    expect(above.textRect!.bottom).toBe(above.rect.top);
  });

  it('n’a pas de pointe du côté qui sort du tracé', () => {
    expect([drawn(episode()), drawn(episode({ toMs: 9000 }))]).toEqual([7, 4]);
    expect([drawn(episode({ shape: 'span' })), drawn(episode({ shape: 'span', toMs: 9000 })),
      drawn(episode({ shape: 'span', atMs: -500, toMs: 9000 }))]).toEqual([5, 3, 1]);
  });

  it('suit la ligne avec le décalage vertical, sans texte si vide', () => {
    const layout = episode({ categoryId: 'cat', offset: { dx: 0, dy: -40 }, text: ' ' });
    expect([layout.rowY, (layout.rect.top + layout.rect.bottom) / 2]).toEqual([110, 70]);
    expect(layout.textRect).toBeNull();
  });

  it('se range entre les bandes et les notes', () => {
    const items = [note(), zone({ id: 'a', shape: 'arrow' }), zone()];
    expect(layoutAnnotations(items, env()).map((l) => l.id)).toEqual(['z', 'a', 'n']);
  });

  it.each(['arrow', 'span'] as const)('%s : les bouts passent avant le corps et le texte', (shape) => {
    const layout = episode({ shape, atMs: 1000, toMs: 3000, yRatio: 0.5 });
    const y = (layout.rect.top + layout.rect.bottom) / 2;
    const part = (x: number, at = y) => edgesOr(hitTestAnnotations([layout], x, at, 10));
    expect([part(202), part(398), part(300)]).toEqual([{ x: 'start' }, { x: 'end' }, 'zone-label']);
    const text = layout.textRect!;
    expect(part((text.left + text.right) / 2, text.bottom - 1)).toBe('zone-label');
    expect(part(300, 60)).toBeNull();
  });
});

describe('texte', () => {
  it('renvoie à la ligne par mots, coupe un mot trop long, limite les lignes', () => {
    expect(wrapText('aaa bbb ccc\nddd', 42, 8, measure)).toEqual(['aaa bbb', 'ccc', 'ddd']);
    expect(wrapText('abcdefghij', 24, 8, measure)).toEqual(['abcd', 'efgh', 'ij']);
    expect(wrapText('un deux trois quatre cinq', 24, 2, measure)).toEqual(['un', 'deu…']);
    const long = wrapText('mot '.repeat(500), 220, 8, measure);
    expect(long).toHaveLength(8);
    expect(long[7]!.endsWith('…')).toBe(true);
    expect(measure(long[7]!)).toBeLessThanOrEqual(220);
  });
});

describe('coût de la mesure', () => {
  it('ne mesure que des préfixes courts, en peu de fois, même pour un texte très long', () => {
    const measured: number[] = [];
    const counting = (text: string) => {
      measured.push(text.length);
      return measure(text);
    };
    expect(truncateText('mot '.repeat(5000), 100, counting)).toBe('mot mot mot mot…');
    expect(measured.length).toBeLessThanOrEqual(20);
    expect(Math.max(...measured)).toBeLessThanOrEqual(33);
    measured.length = 0;
    wrapText('x'.repeat(20_000), 220, 8, counting);
    expect(measured.length).toBeLessThanOrEqual(150);
    // Le mot entier est essayé une fois avant d'être coupé.
    expect(measured.filter((length) => length > 80)).toHaveLength(1);
  });

  it('coupe au plus près : un caractère de plus ne tiendrait pas', () => {
    for (let length = 1; length <= 40; length += 1) {
      for (const width of [0, 5, 6, 12, 47, 48, 100]) {
        const text = 'x'.repeat(length);
        const kept = truncateText(text, width, measure);
        const room = Math.floor(width / 6);
        expect(kept).toBe(length <= room ? text : room > 0 ? `${'x'.repeat(room - 1)}…` : '');
      }
    }
  });

  it('ne remesure un texte que si la place, la taille ou le texte change', () => {
    const counting = jest.fn((text: string) => measure(text));
    const texts = new AnnotationTextCache(counting);
    const items = [note(), zone({ text: 'Un libellé très long' })];
    const move = (dx: number) => layoutAnnotations(items, env({ texts, timeToX: (ms) => 100 + dx + ms / 10 }));
    move(0);
    counting.mockClear();
    move(0);
    move(12);
    expect(counting).not.toHaveBeenCalled();
    layoutAnnotations(items, env({ texts, fontSize: 12 }));
    expect(counting).toHaveBeenCalled();
  });
});

describe('test de position', () => {
  const layouts = layoutAnnotations(
    [zone({ atMs: 500, toMs: 2500 }), note(), note({ id: 'h', show: 'hover', atMs: 3000 })],
    env(),
  );
  const hit = (x: number, y: number) => hitTestAnnotations(layouts, x, y, 10);

  it('trouve chaque partie', () => {
    const bubble = (layouts[1] as NoteLayout).bubble!;
    expect(hit(200, 100)).toEqual({ id: 'n', part: 'tip' });
    expect(hit(bubble.left + 2, bubble.top + 2)).toEqual({ id: 'n', part: 'bubble' });
    expect(hit(400, 100)).toEqual({ id: 'h', part: 'pin' });
    expect(hit(148, 300)).toEqual({ id: 'z', part: 'zone-edge', edges: { x: 'start' } });
    expect(hit(352, 300)).toEqual({ id: 'z', part: 'zone-edge', edges: { x: 'end' } });
    expect(hit(160, 60)).toEqual({ id: 'z', part: 'zone-label' });
    expect(hit(450, 300)).toBeNull();
  });

  it('l’intérieur d’une zone est du vide, hors de son libellé et de ses bords', () => {
    expect(hit(250, 300)).toBeNull();
    expect(hit(250, 60)).toBeNull();
  });

  it('fait passer la pointe et la bulle avant la zone qu’elles couvrent', () => {
    const covered = layoutAnnotations([zone({ atMs: 1000 }), note()], env());
    expect(hitTestAnnotations(covered, 200, 100, 10)).toEqual({ id: 'n', part: 'tip' });
  });

  it('laisse du vide au milieu d’une zone étroite', () => {
    const narrow = layoutAnnotations([zone({ atMs: 1000, toMs: 1300 })], env());
    expect(hitTestAnnotations(narrow, 215, 300, 22)).toBeNull();
    expect(hitTestAnnotations(narrow, 202, 300, 22)!.edges).toEqual({ x: 'start' });
  });
});

describe('aperçu', () => {
  it('retire la ligne quand le patch la met à null', () => {
    const patched = applyAnnotationPatch(note(), { categoryId: null, observableName: null, yRatio: 0.2 });
    expect([patched.categoryId, patched.observableName, patched.yRatio]).toEqual([undefined, undefined, 0.2]);
  });
});
