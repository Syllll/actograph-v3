import {
  isCategoryVisible,
  mergeGraphPreferences,
  projectGraphScale,
  projectImposedMode,
  resolveGraphColor,
  type IGraphPreferences,
  type IObservation,
  type ProjectDisplay,
  type ProjectProtocol,
  type ProjectRow,
} from '@actograph/core';

/** Something of the display was chosen for the whole project. */
export const hasOwnDisplay = (d: ProjectDisplay) =>
  projectGraphScale(d) !== 100 ||
  d.friezeHeight !== undefined ||
  Object.keys(d.colors).length > 0 ||
  Object.values(d.categories).some((c) => !c.visible || projectImposedMode(c) !== undefined);

/** At 100 %, nothing is kept: the graphs have their own height. */
export function withGraphScale({ scale: _, ...display }: ProjectDisplay, percent: number): ProjectDisplay {
  return percent === 100 ? display : { ...display, scale: percent };
}

/** Observables drawn in several colours, as in their chronicles. */
export const differentColors = (legend: { codes: { key: string; name: string; colors: string[] }[] }[]) =>
  legend
    .flatMap((c) => c.codes)
    .filter((n) => new Set(n.colors.map((color) => color.toLowerCase())).size > 1);

/**
 * Each chronicle is drawn as in its own graph: its lines, friezes, colours and
 * settings. Only what the user chose for the project is laid over them.
 */
export function chronicleDisplay(
  view: { rows: ProjectRow[]; protocol: Pick<ProjectProtocol, 'nodes' | 'categories'> },
  display: ProjectDisplay,
  /** Show this category alone, for a moment. */
  only = ''
) {
  // A matched line follows the choices made for the line it is counted with.
  const links = new Map(
    view.protocol.nodes.flatMap((n) => (n.link && n.link !== 'apart' ? [[n.key, n.link] as const] : []))
  );
  const keysOf = (row: ProjectRow) => new Map(row.bindings.map(([id, key]) => [id, links.get(key) ?? key]));
  // Hidden in every chronicle that has it: ticking it shows it everywhere.
  // Hidden in some of them only: those keep it hidden.
  const hidden = new Set(view.protocol.categories.map((c) => c.key));
  for (const row of view.rows) {
    const keys = keysOf(row);
    for (const item of row.source.items)
      if (isCategoryVisible(item)) hidden.delete(keys.get(item.id) ?? '');
  }

  function categoryVisible(key: string) {
    if (only) return key === only;
    return display.categories[key]?.visible ?? !hidden.has(key);
  }

  /** What the graph engine receives, readings aside. */
  function graph(row: ProjectRow): IObservation {
    const keys = keysOf(row);
    const items = row.source.items.map((item) => {
      const key = keys.get(item.id) ?? '';
      const choice = display.categories[key];
      const patch: IGraphPreferences = {};
      if (only) patch.visible = key === only;
      else if (choice && !choice.visible) patch.visible = false;
      else if (choice && hidden.has(key)) patch.visible = true;
      const mode = key.startsWith('cc') ? projectImposedMode(choice) : undefined;
      if (mode) patch.displayMode = mode as IGraphPreferences['displayMode'];
      return {
        ...item,
        graphPreferences: { ...item.graphPreferences, ...patch },
        children: item.children?.map((x) => {
          const color = display.colors[keys.get(x.id) ?? ''];
          return color ? { ...x, graphPreferences: { ...x.graphPreferences, color } } : x;
        }),
      };
    });
    const meta = { ...row.source.graphMeta };
    if (display.friezeHeight !== undefined) meta.graphFriezeHeight = display.friezeHeight;
    return {
      id: row.observationId,
      name: row.source.name,
      mode: row.source.mode ?? undefined,
      meta,
      protocol: { items },
      readings: [],
    } as unknown as IObservation;
  }

  /** Colour of an observable in the graph of one chronicle. */
  function color(row: ProjectRow, code: string) {
    if (display.colors[code]) return display.colors[code];
    const id = row.source.itemIds[row.codes.indexOf(code)];
    for (const category of row.source.items) {
      const item = category.children?.find((x) => x.id === id);
      if (item) return resolveGraphColor(mergeGraphPreferences(category.graphPreferences, item.graphPreferences));
    }
  }

  /** Colours of each observable: several when the chronicles differ. */
  function colors(rows: ProjectRow[]) {
    const result = new Map<string, string[]>();
    for (const row of rows)
      for (const code of new Set(row.codes)) {
        const value = color(row, code);
        const list = result.get(code) ?? [];
        if (value && !list.includes(value)) list.push(value);
        result.set(code, list);
      }
    return result;
  }

  return { categoryVisible, graph, color, colors, categoryKey: (row: ProjectRow, id: string) => keysOf(row).get(id) };
}
export type ChronicleDisplay = ReturnType<typeof chronicleDisplay>;
