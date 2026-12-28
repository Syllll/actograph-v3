import {
  ProjectData,
  ProjectEdit,
  ProjectError,
  projectErrorMessage,
} from '@actograph/core';
import { Door } from '../../contracts/context';
import { formatChronicleId, parseChronicleId } from '../../contracts/ids';
import { Problems } from '../write/problems';
import { refusalReason, UNEXPLAINED_REFUSAL } from './refusal';

export interface EditRequest {
  action: 'create' | 'edit' | 'copy' | 'delete';
  projectId?: string;
  revision?: string;
  name?: string;
  operations?: Record<string, unknown>[];
  requestId?: string;
  dryRun?: boolean;
  confirmationTicket?: string;
}

/** Toutes les références externes, même imbriquées, portent la porte. Le core
 * contrôle la forme fermée et les contraintes métier de chaque ProjectEdit. */
export function parseEdits(door: Door, input: EditRequest, problems: Problems) {
  const { action, name, revision, projectId, operations = [] } = input;
  const reject = (field: string, message: string) =>
    problems.add({ field, message, code: 'INVALID_INPUT' });
  if (action === 'create') {
    if (projectId !== undefined || revision !== undefined)
      reject('projectId', 'Omit projectId and revision for creation.');
  } else if (!projectId || !revision)
    reject('projectId', 'Send projectId and revision from get_project.');
  if (action === 'edit' && !operations.length)
    reject('operations', 'Supply at least one operation.');
  if ((action === 'create' || action === 'copy') !== (name !== undefined))
    reject(
      'name',
      'Use name only for create or copy. To rename, use operations.',
    );
  if ((action === 'copy' || action === 'delete') && operations.length)
    reject('operations', 'Omit operations for copy or delete.');
  const ids = new Map<number, string>();
  const edits = operations.map((op, i) => {
    const at = 'operations[' + i + ']';
    const id = (raw: unknown, key: string) => {
      const value = problems.try(at + '.' + key, () =>
        parseChronicleId(door, raw),
      );
      if (value) ids.set(value, at + '.' + key);
      return value;
    };
    const list = (values: unknown[], key: string) =>
      values.map((v, j) => id(v, key + '[' + j + ']'));
    const edit = { ...op };
    for (const key of ['add', 'remove', 'separate', 'order'])
      if (Array.isArray(op[key])) edit[key] = list(op[key] as unknown[], key);
    if (
      op.split &&
      typeof op.split === 'object' &&
      'observationIds' in op.split &&
      Array.isArray(op.split.observationIds)
    )
      edit.split = {
        ...op.split,
        observationIds: list(op.split.observationIds, 'split.observationIds'),
      };
    const session = op.session;
    if (
      session &&
      typeof session === 'object' &&
      'reference' in session &&
      'others' in session &&
      Array.isArray(session.others)
    )
      edit.session = {
        ...session,
        reference: id(session.reference, 'session.reference'),
        others: list(session.others, 'session.others'),
      };
    if (Array.isArray(op.assignments))
      edit.assignments = op.assignments.map((a, j) => {
        if (!a || typeof a !== 'object' || Array.isArray(a)) return a;
        const field = 'assignments[' + j + '].';
        return {
          ...a,
          observationId: id(a.observationId, field + 'observationId'),
          ...(a.secondOf != null && {
            secondOf: id(a.secondOf, field + 'secondOf'),
          }),
        };
      });
    return edit as ProjectEdit;
  });
  problems.throwIfAny();
  return { ids, edits };
}

/**
 * Note le refus d'une opération. Quand le modèle partagé dit seulement
 * « invalide », la cause est cherchée pour que l'assistant puisse corriger.
 *
 * @param project le projet avant cette opération
 */
export function editProblem(
  problems: Problems,
  i: number,
  error: unknown,
  { door, op, project }: { door: Door; op: ProjectEdit; project: ProjectData },
) {
  if (!(error instanceof ProjectError)) throw error;
  problems.add({
    field: `operations[${i}]`,
    code: error.code,
    message:
      error.code === 'PROJECT_INVALID'
        ? refusalReason({ ...op }, project, (id) =>
            formatChronicleId(door, id),
          ) ?? UNEXPLAINED_REFUSAL
        : projectErrorMessage(error, 'en'),
  });
}
