import { IProtocolItem } from '../types';

export interface ProjectLabel {
  id: string;
  name: string;
}
export interface ProjectCriterion extends ProjectLabel {
  values: ProjectLabel[];
}
export interface ProjectMember {
  observationId: number;
  values: Record<string, string>;
  /** Reference of the same session, the only one that counts. Null: it counts. */
  secondOf: number | null;
  /** [stable protocol item id, local project key] */
  bindings: [string, string][];
  /** Decisions kept for protocol items that are absent for now. Never used in
   * calculations, never exported. */
  dormant?: [string, string][];
}
export interface ProjectSettings {
  includePauses: boolean;
  includeSessionGaps: boolean;
}
export interface ProjectCategoryDisplay {
  visible: boolean;
  /** Read it with `projectImposedMode`: 'frieze' alone was the former default. */
  mode: 'normal' | 'frieze';
  /** The user chose this mode for every chronicle of the project. */
  imposed?: true;
}
/** Only what the user chose for the project. Everything else is drawn as in
 * the graph of each chronicle. */
export interface ProjectDisplay {
  base: 'start' | 'clock';
  /** Former common height of the friezes, no longer used. */
  height: number;
  /** Height of the friezes of every chronicle. Absent: their own height. */
  friezeHeight?: number;
  colors: Record<string, string>;
  categories: Record<string, ProjectCategoryDisplay>;
  /** Height of every graph, in percent of the height it has in its own chronicle
   * (PROJECT_GRAPH_SCALE_MIN to 100). Absent: 100, the graphs as they are. */
  scale?: number;
}
/** Smallest height the user can give to the graphs of a project, in percent. */
export const PROJECT_GRAPH_SCALE_MIN = 30;
/** Height of the graphs of a project, in percent of their own. */
export const projectGraphScale = (display: Pick<ProjectDisplay, 'scale'>) => display.scale ?? 100;
/** Mode chosen for the whole project, or undefined when each chronicle keeps its own. */
export function projectImposedMode(display?: ProjectCategoryDisplay) {
  return display && (display.imposed || display.mode === 'normal') ? display.mode : undefined;
}
export interface ProjectData {
  name: string;
  description: string;
  criteria: ProjectCriterion[];
  groupBy: string | null;
  members: ProjectMember[];
  links: Record<string, string>;
  /** Sets of chronicles declared to be different situations, though observed at
   * the same time. Absent when nobody answered that question. */
  separate?: number[][];
  /** What the user asked to see when there are no groups: two observers of one
   * session, or only the graphs. Absent in projects made before this choice. */
  ungrouped?: 'duo' | 'none';
  settings: ProjectSettings;
  display: ProjectDisplay;
  nextKey: number;
}
export interface Project extends ProjectData {
  id: number;
  revision: string;
  updatedAt: string;
}
export interface ProjectSource {
  id: number;
  name: string;
  items: IProtocolItem[];
  parcours: boolean;
}
export interface ProjectEdit {
  name?: string;
  description?: string;
  add?: number[];
  remove?: number[];
  criteria?: ProjectCriterion[];
  groupBy?: string | null;
  assignments?: {
    observationId: number;
    values?: Record<string, string>;
    secondOf?: number | null;
  }[];
  /** One session coded several times: only the reference counts. */
  session?: { reference: number; others: number[] };
  /** Different situations at the same time: all of them count. One set, or several. */
  separate?: number[] | number[][];
  /** Replaces every set declared different so far, to take an answer back. Empty: none. */
  separated?: number[][];
  /** Null: back to what the sessions show. */
  ungrouped?: 'duo' | 'none' | null;
  /** Every chronicle of the project, in the order the user wants to see them: the
   * members once `add` and `remove` are applied, each one once. */
  order?: number[];
  settings?: ProjectSettings;
  display?: ProjectDisplay;
  /** Several lines at once: all of them, or none. */
  link?: { from: string | string[]; to: string | null };
  /** Every decision of an earlier version of the project, to take an answer back. Those
   * that no longer apply are ignored. */
  links?: Record<string, string>;
  split?: { key: string; observationIds: number[] };
}

/** The sets of an edit, whichever way they are written. */
export function separateSets({ separate }: Pick<ProjectEdit, 'separate'>) {
  if (separate === undefined) return [];
  check(Array.isArray(separate) && separate.length <= 1000);
  return (separate.some(Array.isArray) ? separate : [separate]) as number[][];
}

export function emptyProject(name: string): ProjectData {
  return {
    name,
    description: '',
    criteria: [],
    groupBy: null,
    members: [],
    links: {},
    nextKey: 1,
    settings: { includePauses: true, includeSessionGaps: true },
    display: { base: 'start', height: 28, colors: {}, categories: {} },
  };
}
export function projectName(name: string) {
  return name.normalize('NFC').trim().replace(/\s+/gu, ' ').toLowerCase();
}
export class ProjectError extends Error {
  constructor(
    public code:
      | 'PROJECT_INVALID'
      | 'PROJECT_TOO_LARGE'
      | 'PROJECT_FILE_INVALID'
      | 'PROJECT_PARCOURS'
      | 'PROJECT_EXPORT_CHRONICLE'
      | 'PROJECT_TOO_MANY_READINGS'
      | 'PROJECT_IMPORT_BUSY' = 'PROJECT_INVALID',
    /** Name of the chronicle at fault, for PROJECT_EXPORT_CHRONICLE. */
    public chronicle?: string,
  ) {
    super(code);
  }
}
export function check(value: unknown): asserts value {
  if (!value) throw new ProjectError();
}

/** A missing reference indicates inconsistent input, never a zero value. */
export function required<T>(value: T | null | undefined): T {
  check(value != null);
  return value;
}
