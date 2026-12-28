import { IJchronicImport, IJchronicProtocolItem } from '../import/types';
import {
  BackgroundPatternEnum,
  DisplayModeEnum,
  ObservationModeEnum,
  ProtocolItemActionEnum,
  ReadingTypeEnum,
} from '../enums';
import { isExchangeCalendarTime } from '../exchange/documents';
import { isValidTimeZone } from '../utils/observation-time-zone';
import { IProtocolItem } from '../types';
import { ProjectData, ProjectError, ProjectSource, check } from './model';
import { fields, label, validateData } from './edit';
import { reconcileProject } from './protocol';
import { projectSource } from './periods';
import { projectKind } from './arrange';

export const PROJECT_FILE_BYTES = 100 * 1024 * 1024;
export const PROJECT_WEB_FILE_BYTES = 25 * 1024 * 1024;
export const PROJECT_WEB_MAX_READINGS = 300000;
export function projectFileMaxBytes(web: boolean) {
  return web ? PROJECT_WEB_FILE_BYTES : PROJECT_FILE_BYTES;
}
interface PortableMember {
  name: string;
  values: Record<string, string>;
  secondOf: number | null;
  bindings: [position: number, name: string, key: string][];
}
export interface ProjectFile {
  format: 'actograph-project';
  version: 1;
  project: Omit<ProjectData, 'members'> & { members: PortableMember[] };
  chronicles: IJchronicImport[];
}
function flat(items: IProtocolItem[]) {
  return items.flatMap((c) => [c, ...(c.children ?? [])]);
}
function text(value: unknown) {
  if (value !== undefined) check(typeof value === 'string' && value.length <= 100000);
}
function object(v: unknown) {
  check(v && typeof v === 'object' && !Array.isArray(v));
}
function safeJson(v: unknown, depth = 0) {
  check(depth < 32);
  if (typeof v === 'number') check(Number.isFinite(v));
  if (typeof v === 'string') check(!v.includes('\0'));
  if (v && typeof v === 'object') {
    if (Array.isArray(v)) {
      for (const child of v) safeJson(child, depth + 1);
      return;
    }
    for (const [key, value] of Object.entries(v)) {
      check(!['__proto__', 'constructor', 'prototype'].includes(key) && !key.includes('\0'));
      safeJson(value, depth + 1);
    }
  }
}
function itemFields(x: IJchronicProtocolItem, category: boolean) {
  fields(x, 'type name description action order meta graphPreferences children');
  // The ordinary import accepts empty names, repeated names and a null order.
  check(typeof x.name === 'string' && x.name.length <= 10000 && !x.name.includes('\0'));
  text(x.description);
  check(x.type === (category ? 'category' : 'observable'));
  if (x.order != null) check(Number.isSafeInteger(x.order));
  if (x.action !== undefined)
    check(Object.values(ProtocolItemActionEnum).includes(x.action as ProtocolItemActionEnum));
  if (x.meta !== undefined) object(x.meta);
  if (x.children !== undefined)
    check(Array.isArray(x.children) && (category || !x.children.length));
  const g = x.graphPreferences;
  if (g !== undefined) {
    fields(
      g,
      'color strokeWidth displayMode backgroundPattern supportCategoryName supportCategoryId supportGroupName visible showLabel',
    );
    check(g.supportCategoryId == null);
    // An unknown colour is ignored, as in the ordinary import.
    if (g.color != null) check(typeof g.color === 'string' && g.color.length <= 100);
    if (g.strokeWidth != null)
      check(typeof g.strokeWidth === 'number' && g.strokeWidth >= 0 && g.strokeWidth <= 100);
    if (g.displayMode != null) check(Object.values(DisplayModeEnum).includes(g.displayMode));
    if (g.backgroundPattern != null)
      check(Object.values(BackgroundPatternEnum).includes(g.backgroundPattern));
    for (const v of [g.visible, g.showLabel]) if (v != null) check(typeof v === 'boolean');
    for (const v of [g.supportCategoryName, g.supportGroupName]) if (v != null) text(v);
  }
}
function validateChronic(c: IJchronicImport, id: number): ProjectSource {
  fields(c, 'version exportedAt observation protocol readings');
  check(c.version === '1.0.0' && isExchangeCalendarTime(c.exportedAt));
  const o = c.observation;
  fields(o, 'name description mode videoPath meta createdAt updatedAt');
  label(o.name, 10000);
  text(o.description);
  text(o.videoPath);
  check(isExchangeCalendarTime(o.createdAt) && isExchangeCalendarTime(o.updatedAt));
  if (o.mode !== undefined) check(o.mode && Object.values(ObservationModeEnum).includes(o.mode));
  if (o.meta !== undefined) {
    object(o.meta);
    if (o.meta?.timeZone != null) check(isValidTimeZone(o.meta.timeZone));
  }
  let index = 0;
  if (c.protocol !== undefined) {
    fields(c.protocol, 'name description items');
    label(c.protocol.name, 10000);
    text(c.protocol.description);
    check(Array.isArray(c.protocol.items));
  }
  const items = (c.protocol?.items ?? []).map((cat) => {
    itemFields(cat, true);
    const item = {
      ...cat,
      id: String(index++),
      children: (cat.children ?? []).map((x) => {
        itemFields(x, false);
        return { ...x, id: String(index++) };
      }),
    };
    check(index <= 5000);
    check(item.children.filter((x) => x.meta?.role === 'stateEnd').length <= 1);
    return item as IProtocolItem;
  });
  if (c.readings !== undefined) {
    check(Array.isArray(c.readings) && c.readings.length <= 100000);
    for (const r of c.readings) {
      fields(r, 'name type dateTime description sortOrder');
      check(
        typeof r.name === 'string' &&
          r.name.length <= 10000 &&
          Object.values(ReadingTypeEnum).includes(r.type as ReadingTypeEnum),
      );
      text(r.description);
      check(
        isExchangeCalendarTime(r.dateTime) &&
          new Date(r.dateTime).getUTCFullYear() >= 1 &&
          new Date(r.dateTime).getUTCFullYear() <= 9999,
      );
      if (r.sortOrder !== undefined)
        check(
          typeof r.sortOrder === 'number' && Number.isSafeInteger(r.sortOrder) && r.sortOrder >= 0,
        );
    }
  }
  const source = projectSource({ ...o, items, id });
  if (source.parcours) throw new ProjectError('PROJECT_PARCOURS');
  return source;
}

/** Remap only after checking the position AND the original name. */
export function bindProjectFile(file: ProjectFile, sources: ProjectSource[]): ProjectData {
  const members = file.project.members.map((m, i) => {
    fields(m, 'name values secondOf bindings');
    const source = sources[i];
    check(source && m.name === file.chronicles[i].observation.name && Array.isArray(m.bindings));
    const items = flat(source.items);
    const bindings = m.bindings.map((binding): [string, string] => {
      check(Array.isArray(binding) && binding.length === 3);
      const [position, name, key] = binding;
      check(
        Number.isSafeInteger(position) &&
          items[position]?.name === name &&
          typeof key === 'string' &&
          /^[oc][cd][1-9]\d{0,9}$/.test(key) &&
          Number(key.slice(2)) < file.project.nextKey,
      );
      return [items[position].id, key];
    });
    check(m.secondOf === null || Number.isSafeInteger(m.secondOf));
    return {
      observationId: source.id,
      values: m.values,
      secondOf: m.secondOf === null ? null : sources[m.secondOf].id,
      bindings,
    };
  });
  const { separate } = file.project;
  if (separate !== undefined)
    check(
      Array.isArray(separate) &&
        separate.every((ids) => Array.isArray(ids) && ids.every((i) => sources[i])),
    );
  const data = {
    ...file.project,
    members,
    ...(separate && { separate: separate.map((ids) => ids.map((i) => sources[i].id)) }),
  };
  validateData(data);
  const { data: clean, nodes } = reconcileProject(data, sources);
  check(clean.nextKey === data.nextKey);
  for (const [i, m] of members.entries())
    check(JSON.stringify(clean.members[i].bindings) === JSON.stringify(m.bindings));
  for (const [k, v] of Object.entries(data.links))
    check(typeof v === 'string' && clean.links[k] === v);
  for (const k of ['colors', 'categories'] as const)
    check(Object.keys(clean.display[k]).length === Object.keys(data.display[k]).length);
  const seen = new Set<string>();
  for (const n of nodes) {
    for (const s of n.sources) {
      const k =
        s.observationId + '/' + (!n.category && n.link && n.link !== 'apart' ? n.link : n.key);
      check(!seen.has(k));
      seen.add(k);
    }
  }
  return data;
}

function checkSize(content: string) {
  if (
    content.length > PROJECT_FILE_BYTES ||
    new TextEncoder().encode(content).length > PROJECT_FILE_BYTES
  )
    throw new ProjectError('PROJECT_TOO_LARGE');
}
export function readProjectFile(content: string): ProjectFile {
  try {
    checkSize(content);
    const file: ProjectFile = JSON.parse(content);
    fields(file, 'format version project chronicles');
    check(
      file.format === 'actograph-project' &&
        file.version === 1 &&
        Array.isArray(file.chronicles) &&
        file.chronicles.length <= 300,
    );
    check(
      Array.isArray(file.project.members) && file.project.members.length === file.chronicles.length,
    );
    safeJson(file);
    const sources = file.chronicles.map((c, i) => validateChronic(c, i + 1));
    bindProjectFile(file, sources);
    return file;
  } catch (e) {
    if (e instanceof ProjectError && e.code !== 'PROJECT_INVALID') throw e;
    throw new ProjectError('PROJECT_FILE_INVALID');
  }
}
export function writeProjectFile(
  p: ProjectData,
  sources: ProjectSource[],
  chronicles: IJchronicImport[],
): string {
  const { name, description, criteria, groupBy, ungrouped, settings, nextKey } = p;
  // Only items that exist now are exported, not the decisions kept for absent ones.
  const live = new Set(p.members.flatMap((m) => m.bindings.map(([, key]) => key)));
  const keep = <T>(record: Record<string, T>) =>
    Object.fromEntries(Object.entries(record).filter(([key]) => live.has(key)));
  const links = Object.fromEntries(
    Object.entries(p.links).filter(([k, v]) => live.has(k) && (v === 'apart' || live.has(v))),
  );
  const display = {
    ...p.display,
    colors: keep(p.display.colors),
    categories: keep(p.display.categories),
  };
  const members = p.members.map((m, i): PortableMember => {
    const source = sources[i];
    check(source.id === m.observationId);
    const positions = new Map(flat(source.items).map((x, j) => [x.id, { j, name: x.name }]));
    return {
      name: source.name,
      values: m.values,
      secondOf: m.secondOf === null ? null : sources.findIndex((s) => s.id === m.secondOf),
      bindings: m.bindings.map(([id, key]) => {
        const item = positions.get(id);
        check(item);
        return [item.j, item.name, key];
      }),
    };
  });
  const position = new Map(sources.map((s, i) => [s.id, i]));
  const separate = (p.separate ?? [])
    .map((ids) => ids.flatMap((id) => position.get(id) ?? []))
    .filter((ids) => ids.length > 1);
  // Versions before this choice refuse the field: write it only when they would show
  // something else.
  const inferred = projectKind({ groupBy: null, members: p.members });
  const file: ProjectFile = {
    format: 'actograph-project',
    version: 1,
    project: {
      name,
      description,
      criteria,
      groupBy,
      ...(ungrouped && ungrouped !== inferred && { ungrouped }),
      settings,
      display,
      links,
      ...(separate.length && { separate }),
      nextKey,
      members,
    },
    chronicles,
  };
  const content = JSON.stringify(file);
  try {
    readProjectFile(content);
  } catch (e) {
    if (!(e instanceof ProjectError) || e.code !== 'PROJECT_FILE_INVALID') throw e;
    for (const [i, c] of chronicles.entries()) {
      try {
        validateChronic(JSON.parse(JSON.stringify(c)), i + 1);
      } catch {
        throw new ProjectError('PROJECT_EXPORT_CHRONICLE', c.observation.name);
      }
    }
    throw e;
  }
  return content;
}
