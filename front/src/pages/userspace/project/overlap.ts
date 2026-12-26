import {
  projectName,
  projectSource,
  splitCategoryObservables,
  type ProjectObservation,
  type ProjectSource,
} from '@actograph/core';

export type ProjectChoice = ProjectSource & { unreadable?: boolean };
/** Keep the same time basis as the chronicle and isolate unreadable protocols
 * so a single damaged entry cannot prevent choosing any other chronicle. */
export function projectChoice(
  row: Omit<ProjectObservation, 'items'> & { protocol?: { items?: string } }
): ProjectChoice {
  try {
    const items = JSON.parse(row.protocol?.items ?? '[]');
    const valid = (item: ProjectSource['items'][number]): boolean =>
      typeof item?.id === 'string' &&
      typeof item.name === 'string' &&
      (item.children === undefined || (Array.isArray(item.children) && item.children.every(valid)));
    if (Array.isArray(items) && items.every(valid)) return projectSource({ ...row, items });
  } catch {
    // The project API also treats invalid JSON as an empty protocol.
  }
  return { ...projectSource({ ...row, items: [] }), unreadable: true };
}

interface Code {
  key: string;
  name: string;
}
interface Category extends Code {
  codes: Code[];
}
const prepared = new WeakMap<ProjectSource, Category[]>();
/** Normalised names of a protocol, computed once per chronicle. */
export function prepare(source: ProjectSource) {
  let result = prepared.get(source);
  if (!result) {
    result = source.items.map((c) => ({
      name: c.name,
      key: JSON.stringify([c.action ?? 'continuous', projectName(c.name)]),
      codes: splitCategoryObservables(c).stateObservables.map((i) => ({
        name: i.name,
        key: projectName(i.name),
      })),
    }));
    prepared.set(source, result);
  }
  return result;
}

interface Tally {
  n: number;
  label: string;
  codes: Map<string, { n: number; label: string }>;
}
const count = <K>(map: Map<K, number>, key: K) => map.set(key, (map.get(key) ?? 0) + 1);

/**
 * What the chronicles of a selection hold, by category and observable, so that
 * the comparison of one chronicle with all the others does not rescan them all.
 */
export class OverlapTally {
  private readonly cats = new Map<string, Tally>();
  add(source: ProjectSource, by = 1) {
    for (const c of prepare(source)) {
      let cat = this.cats.get(c.key);
      if (!cat) this.cats.set(c.key, (cat = { n: 0, label: c.name, codes: new Map() }));
      cat.n += by;
      for (const x of c.codes) {
        let code = cat.codes.get(x.key);
        if (!code) cat.codes.set(x.key, (code = { n: 0, label: x.name }));
        code.n += by;
      }
    }
  }
  remove(source: ProjectSource) {
    this.add(source, -1);
  }
  /** Same result as `projectOverlap(source, others)`; `included` says whether `source` is in the tally. */
  overlap(source: ProjectSource, included: boolean) {
    const mine = prepare(source);
    const ownCats = new Map<string, number>();
    const ownCodes = new Map<string, number>();
    if (included)
      for (const c of mine) {
        count(ownCats, c.key);
        for (const x of c.codes) count(ownCodes, c.key + '\0' + x.key);
      }
    const others = (key: string) => {
      const cat = this.cats.get(key);
      if (!cat || cat.n - (ownCats.get(key) ?? 0) <= 0) return undefined;
      const codes = new Map<string, string>();
      for (const [k, v] of cat.codes)
        if (v.n - (ownCodes.get(key + '\0' + k) ?? 0) > 0) codes.set(k, v.label);
      return { label: cat.label, codes };
    };
    const common: string[] = [];
    const extra: string[] = [];
    const missing: string[] = [];
    let union = 0;
    for (const key of this.cats.keys()) if (others(key)) union++;
    for (const c of mine) {
      const theirs = others(c.key);
      if (theirs && c.codes.some((x) => theirs.codes.has(x.key))) common.push(c.name);
      if (!theirs) extra.push(c.name);
      else for (const x of c.codes) if (!theirs.codes.has(x.key)) extra.push(x.name);
    }
    const own = new Set(mine.map((c) => c.key));
    for (const key of this.cats.keys()) {
      const theirs = others(key);
      if (!theirs) continue;
      if (!own.has(key)) missing.push(theirs.label);
      else {
        const mineCodes = new Set(mine.find((c) => c.key === key)?.codes.map((x) => x.key));
        for (const [code, label] of theirs.codes) if (!mineCodes.has(code)) missing.push(label);
      }
    }
    const same =
      mine.length === union &&
      mine.every((c) => {
        const theirs = others(c.key);
        return theirs?.codes.size === c.codes.length && c.codes.every((x) => theirs.codes.has(x.key));
      });
    return { common, same, extra, missing, differences: [...new Set([...extra, ...missing])] };
  }
}
