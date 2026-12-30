import type { AxiosInstance } from 'axios';
import { api } from '@lib-improba/boot/axios';
import httpUtils from '@services/utils/http.utils';
import type {
  Project,
  ProjectCandidate,
  ProjectChronicle,
  ProjectDuplicate,
  ProjectEdit,
  ProjectSource,
} from '@actograph/core';
import { ProjectError, projectFileMaxBytes } from '@actograph/core';
import { isWeb } from 'src/platform/runtime';
import { observationService } from '@services/observations/index.service';
import type { IObservation } from '@services/observations/interface';

export type Summary = Pick<Project, 'id' | 'name' | 'description' | 'updatedAt'> & {
  observationIds: number[];
  secondCodings: number;
};
export type Snapshot = {
  project: Project;
  chronicles: ProjectChronicle[];
  duplicates: ProjectDuplicate[];
  /** Chronicles whose protocol cannot be read: they stay in the project, counted as empty. */
  unreadable?: number[];
};
const url = (suffix = '') => httpUtils.apiUrl() + '/projects' + suffix;
const slow = { timeout: 180000 };
export const projectService = {
  async list(id?: number) {
    return (await (api() as AxiosInstance).get<Summary[]>(url(id ? '/observation/' + id : ''))).data;
  },
  async read(id: number) {
    return (await (api() as AxiosInstance).get<{ project: Project }>(url('/' + id))).data.project;
  },
  /** With the protocols of its chronicles. */
  async readSources(id: number) {
    return (
      await (api() as AxiosInstance).get<{ project: Project; sources: ProjectSource[] }>(url('/' + id))
    ).data;
  },
  async analysis(id: number) {
    return (await (api() as AxiosInstance).get<Snapshot>(url('/' + id + '/analysis'), slow)).data;
  },
  /** Every chronicle of the account, without its readings. */
  async candidates() {
    return (await (api() as AxiosInstance).get<ProjectCandidate[]>(url('/candidates'), slow)).data;
  },
  async create(edit: ProjectEdit) {
    return (await (api() as AxiosInstance).post<Project>(url(), edit)).data;
  },
  async update({ id, revision }: Project, edit: ProjectEdit) {
    return (await (api() as AxiosInstance).patch<Project>(url('/' + id), { revision, edit })).data;
  },
  async copy({ id, revision }: Project, name: string) {
    return (await (api() as AxiosInstance).post<Project>(url('/' + id + '/copy'), { revision, name })).data;
  },
  async remove({ id, revision }: Project) {
    await (api() as AxiosInstance).delete(url('/' + id), { data: { revision } });
  },
  async exportFile(id: number) {
    return (
      await (api() as AxiosInstance).get<string>(url('/' + id + '/export'), {
        ...slow,
        responseType: 'text',
        transformResponse: (x) => x,
      })
    ).data;
  },
  async importFile(path: string) {
    if (!window.api) throw new Error();
    // Check before allocating a base64 copy, including in the Electron main process.
    const max = projectFileMaxBytes(isWeb);
    const stat = await window.api.getFileStats?.(path);
    if ((stat?.size ?? 0) > max) throw new ProjectError('PROJECT_TOO_LARGE');
    const read = await window.api.readFileBinary(path);
    if (!read.success || !read.data) throw new ProjectError('PROJECT_FILE_INVALID');
    if (read.data.length > Math.ceil(max / 3) * 4)
      throw new ProjectError('PROJECT_TOO_LARGE');
    const binary = atob(read.data);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    const form = new FormData();
    form.append('file', new Blob([bytes]), 'project.jproject');
    return (
      await (api() as AxiosInstance).post<Project & { chroniclesCreated?: number }>(url('/import'), form, slow)
    ).data;
  },
};

// Fetch light rows only. Filtering and pagination operate on the combined catalogue.
export async function catalogue(orderBy = 'updatedAt', searchString?: string, active = () => true) {
  const rows: IObservation[] = [];
  while (active()) {
    const page = await observationService.findWithPagination(
      { orderBy, order: orderBy === 'name' ? 'ASC' : 'DESC', limit: 500, offset: rows.length },
      { searchString }
    );
    rows.push(...page.results);
    if (!page.results.length || rows.length >= page.count) break;
  }
  return rows;
}
