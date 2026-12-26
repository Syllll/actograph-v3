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
export interface ProjectDisplay {
  base: 'start' | 'clock';
  height: number;
  colors: Record<string, string>;
  categories: Record<string, { visible: boolean; mode: 'normal' | 'frieze' }>;
}
export interface ProjectData {
  name: string;
  description: string;
  criteria: ProjectCriterion[];
  groupBy: string | null;
  members: ProjectMember[];
  links: Record<string, string>;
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
  settings?: ProjectSettings;
  display?: ProjectDisplay;
  link?: { from: string; to: string | null };
  split?: { key: string; observationIds: number[] };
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
