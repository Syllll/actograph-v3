import {
  analyzeProject,
  DisplayModeEnum,
  editProject,
  emptyProject,
  ProtocolItemActionEnum,
  type IGraphPreferences,
  type ProjectChronicle,
  type ProjectDisplay,
} from '@actograph/core';
import {
  chronicleDisplay,
  colorChoices,
  colorClashes,
  differentColors,
  hasOwnDisplay,
  withGraphScale,
} from './chronicle';

function chronicle(id: number, preferences: IGraphPreferences, color: string): ProjectChronicle {
  return {
    id,
    name: String(id),
    parcours: false,
    status: 'ready',
    elapsed: 1000,
    startMs: 0,
    timeZone: 'UTC',
    pauses: [],
    gaps: [],
    totalReadings: 3,
    itemIds: ['x' + id],
    periods: [[0, 0, 1000, 0]],
    graphMeta: { graphFriezeHeight: 10 + id },
    items: [
      {
        id: 'a' + id,
        name: 'A',
        action: ProtocolItemActionEnum.Continuous,
        graphPreferences: { ...preferences, color },
        children: [{ id: 'x' + id, name: 'X' }],
      },
    ] as ProjectChronicle['items'],
  };
}
function setup(display: Partial<ProjectDisplay> = {}, hiddenIn: number[] = []) {
  const sources = [
    chronicle(1, { displayMode: DisplayModeEnum.Normal, visible: !hiddenIn.includes(1) }, '#ff0000'),
    chronicle(2, { displayMode: DisplayModeEnum.Frieze, visible: !hiddenIn.includes(2) }, '#0000ff'),
  ];
  const data = editProject(emptyProject('Test'), sources, { add: [1, 2] });
  const view = analyzeProject(data, sources);
  const full = { ...view.protocol.data.display, ...display };
  const own = chronicleDisplay(view, full);
  const drawn = view.rows.map((row) => {
    const o = own.graph(row) as unknown as {
      protocol: { items: ProjectChronicle['items'] };
      meta: Record<string, unknown>;
    };
    const [item] = o.protocol.items;
    const { displayMode, visible } = item.graphPreferences ?? {};
    return [displayMode, visible, o.meta.graphFriezeHeight, item.children?.[0].graphPreferences?.color];
  });
  return { view, own, drawn, key: view.protocol.categories[0].key, code: view.protocol.categories[0].codes[0].key };
}
const { key, code } = setup();

it('keeps lines as lines, friezes as friezes, and the settings of each chronicle', () => {
  const { own, drawn, view } = setup();
  expect(drawn).toEqual([
    ['normal', true, 11, undefined],
    ['frieze', true, 12, undefined],
  ]);
  expect(own.colors(view.rows).get(code)).toEqual(['#ff0000', '#0000ff']);
  expect(hasOwnDisplay(view.protocol.data.display)).toBe(false);
});
it('does not take the former automatic frieze for a choice of the user', () => {
  const old = { categories: { [key]: { visible: true, mode: 'frieze' as const } }, height: 28 };
  expect(setup(old).drawn.map((x) => x[0])).toEqual(['normal', 'frieze']);
  expect(hasOwnDisplay({ ...setup().view.protocol.data.display, ...old })).toBe(false);
});
it('applies to every chronicle what the user chose for the project', () => {
  const { drawn } = setup({
    friezeHeight: 50,
    colors: { [code]: '#123456' },
    categories: { [key]: { visible: true, mode: 'frieze', imposed: true } },
  });
  expect(drawn).toEqual([
    ['frieze', true, 50, '#123456'],
    ['frieze', true, 50, '#123456'],
  ]);
  expect(setup({ categories: { [key]: { visible: false, mode: 'frieze' } } }).drawn.map((x) => x[1])).toEqual([
    false,
    false,
  ]);
});
it('leaves a category hidden where its chronicle hides it, and shows one hidden everywhere on request', () => {
  const chosen = { categories: { [key]: { visible: true, mode: 'frieze' as const } } };
  expect(setup({}, [2]).own.categoryVisible(key)).toBe(true);
  expect(setup(chosen, [2]).drawn.map((x) => x[1])).toEqual([true, false]);
  expect(setup({}, [1, 2]).own.categoryVisible(key)).toBe(false);
  expect(setup(chosen, [1, 2]).drawn.map((x) => x[1])).toEqual([true, true]);
});
it('shows one category alone, even one the user hid, without changing the project', () => {
  const { view } = setup();
  const display = { ...view.protocol.data.display, categories: { [key]: { visible: false, mode: 'frieze' as const } } };
  const shown = (only: string) => {
    const own = chronicleDisplay(view, display, only);
    const o = own.graph(view.rows[0]) as unknown as { protocol: { items: ProjectChronicle['items'] } };
    return [own.categoryVisible(key), o.protocol.items[0].graphPreferences?.visible];
  };
  expect(shown(key)).toEqual([true, true]);
  expect(shown('another')).toEqual([false, false]);
  expect(shown('')).toEqual([false, false]);
});
it('keeps a height only when it is not the one of the chronicles', () => {
  const { display } = setup().view.protocol.data;
  const small = withGraphScale(display, 45);
  expect(small).toEqual({ ...display, scale: 45 });
  expect(hasOwnDisplay(small)).toBe(true);
  expect(withGraphScale(small, 100)).toEqual(display);
  expect(withGraphScale(small, 100)).not.toHaveProperty('scale');
});
it('finds the observables drawn in several colours, until the project gives them one', () => {
  const found = ({ own, view }: ReturnType<typeof setup>) => {
    const colors = own.colors(view.rows);
    const codes = view.protocol.categories[0].codes.map((n) => ({ ...n, colors: colors.get(n.key) ?? [] }));
    return differentColors([{ codes }]).map((n) => n.name);
  };
  expect(found(setup())).toEqual(['X']);
  expect(found(setup({ colors: { [code]: '#123456' } }))).toEqual([]);
  expect(differentColors([{ codes: [{ key: 'a', name: 'A', colors: ['#ABCDEF', '#abcdef'] }] }])).toEqual([]);
});

describe('common colours', () => {
  const palettes = [
    ['#111111', '#222222', '#333333'],
    ['#444444', '#222222', '#555555'],
    ['#444444', '#222222', '#333333'],
  ];
  const sources = palettes.map(
    (colors, i): ProjectChronicle => ({
      ...chronicle(i + 1, {}, '#000000'),
      itemIds: ['x', 'y', 'z'],
      items: [
        {
          id: 'a',
          name: 'A',
          action: ProtocolItemActionEnum.Continuous,
          children: colors.map((color, n) => ({ id: 'xyz'[n], name: 'XYZ'[n], graphPreferences: { color } })),
        },
      ] as ProjectChronicle['items'],
    })
  );
  const data = editProject(emptyProject('Test'), sources, { add: [1, 2, 3] });
  const view = analyzeProject(data, sources);
  const { display } = data;
  const [x, , z] = view.protocol.categories[0].codes.map((n) => n.key);

  it('lists only the observables drawn in several colours, the most frequent first', () => {
    const list = colorChoices(view, display, view.rows);
    expect(list.map((c) => c.codes.map((n) => n.name))).toEqual([['X', 'Z']]);
    expect(list[0].codes[0].options).toEqual([
      { color: '#444444', ids: [2, 3] },
      { color: '#111111', ids: [1] },
    ]);
    // Still there once a common colour is chosen: the choice can be changed.
    expect(colorChoices(view, { ...display, colors: { [x]: '#444444' } }, view.rows)).toEqual(list);
    const hidden = { [view.protocol.categories[0].key]: { visible: false, mode: 'normal' as const } };
    expect(colorChoices(view, { ...display, categories: hidden }, view.rows)).toEqual([]);
  });

  it('warns when two observables would become alike', () => {
    const clashes = (colors: Record<string, string>) => [...colorClashes(view, display, view.rows, colors)];
    expect(clashes({ [x]: '#444444', [z]: '#333333' })).toEqual([]);
    expect(clashes({ [x]: '#222222' })).toEqual([[x, ['Y']]]);
    expect(clashes({ [x]: '#333333', [z]: '#333333' })).toEqual([
      [x, ['Z']],
      [z, ['X']],
    ]);
  });
});
