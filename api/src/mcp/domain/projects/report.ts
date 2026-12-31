import {
  analyzeProject,
  compareProject,
  Project,
  ProjectAnalysis,
  projectAfter,
  projectAgreement,
  ProjectChronicle,
  projectConditional,
  ProjectDuplicate,
  projectGaps,
  projectInterruptions,
  projectKind,
  projectMessages,
  projectNameQuestions,
  projectRows,
} from '@actograph/core';
import type { Door } from '../../contracts/context';
import { McpToolError } from '../../contracts/errors';
import {
  formatChronicleId,
  formatProjectId,
  parseChronicleId,
} from '../../contracts/ids';
import { assertFits, jsonSize, MAX_RESULT_BYTES } from '../read/limits';
import { missing } from './storage';

export interface Page {
  offset?: number;
  limit?: number;
}
export interface Report extends Page {
  projectId: string;
  groupBy?: string | null;
  category?: string;
  after?: string;
  condition?: string;
  cutBy?: string;
  tracked?: string[];
  second?: string;
  tolerance?: number;
}
const messages = projectMessages.en;

export function paged(
  base: Record<string, unknown>,
  lists: Record<string, unknown[]>,
  { offset = 0, limit = 300 }: Page,
) {
  const length = Math.max(...Object.values(lists).map((list) => list.length));
  let size = limit;
  for (;;) {
    const page = {
      ...base,
      ...Object.fromEntries(
        Object.entries(lists).map(([k, v]) => [
          k,
          v.slice(offset, offset + size),
        ]),
      ),
      nextOffset: offset + size < length ? offset + size : null,
    };
    if (size === 1 || jsonSize(page) < MAX_RESULT_BYTES - 1000)
      return assertFits(
        page,
        'Use a smaller project or export_project for the complete data.',
      );
    size = Math.floor(size / 2);
  }
}

/** `grouped` : le projet compare des groupes (`groupBy` non nul). */
export function projectWarnings(
  view: ProjectAnalysis,
  duplicates: ProjectDuplicate[],
  grouped: boolean,
) {
  const { smallSample, uneven, own, lines, rows, protocol } = view;
  const warnings = [];
  // Sans groupes, rien n'est comparé : la remarque sur les groupes n'a pas lieu.
  if (smallSample && grouped) warnings.push(messages.PROJECT_SMALL_SAMPLE);
  if (
    uneven ||
    lines.some(
      (l) =>
        l.rates.length < view.groups.length ||
        l.rates.some((g) => g.n < g.size),
    ) ||
    own.length
  )
    warnings.push(
      'Protocols differ. Missing observables are excluded, never counted as zero. Check n against size.',
    );
  if (uneven)
    warnings.push(
      'Categories differ. Overall readings per hour cannot be compared.',
    );
  if (own.length) warnings.push(messages.PROJECT_OWN);
  if (view.groups.length > 1 && !view.shared.length)
    warnings.push('No shared observable. Do not compare these groups.');
  if (duplicates.length)
    warnings.push(
      messages.PROJECT_DUPLICATE +
        ' See duplicates in get_project. Ask the user what they are, never decide.',
    );
  if (protocol.pending.length || protocol.matches.length)
    warnings.push(
      'Ask the observer before matching differently named observables.',
    );
  for (const status of [
    'empty',
    'unfinished',
    'parcours',
    'unset',
    'second',
  ] as const) {
    const n = rows.filter((x) => x.status === status).length;
    if (n)
      warnings.push(
        `${n} ${
          status === 'unset' ? 'without a group' : status
        } excluded from group means.`,
      );
  }
  return warnings;
}

/** What separates the groups for each observable, as on the comparison page. */
function landmarks(door: Door, view: ProjectAnalysis) {
  if (view.groups.length < 2) return new Map<string, object>();
  const id = (x: number) => formatChronicleId(door, x);
  return new Map(
    projectGaps(view).map(({ code, status, crossing, pairs }) => [
      code,
      {
        status,
        crossing,
        pairs: pairs.map((p) => ({
          higher: p.high.name,
          lower: p.low.name,
          distance: p.distance,
          exceptions: p.exceptions.map(id),
        })),
      },
    ]),
  );
}

function extra(door: Door, view: ProjectAnalysis, r: Report) {
  const category = r.category ?? '';
  if (
    [r.after, r.condition, r.cutBy, r.second].filter((x) => x !== undefined)
      .length > 1 ||
    (r.tolerance !== undefined && r.second === undefined) ||
    (r.tracked !== undefined && r.cutBy === undefined)
  )
    throw new McpToolError(
      'INVALID_INPUT',
      'Choose one analysis: after, condition, cutBy with tracked, or second with optional tolerance.',
    );
  if (r.second !== undefined) {
    const second = parseChronicleId(door, r.second);
    if (!view.rows.some((row) => row.observationId === second)) throw missing();
    const a = projectAgreement(view, category, second, r.tolerance);
    return {
      agreement: a && {
        n: a.n,
        onlyOne: a.onlyOne.map((x) => ({
          name: x.name,
          chronicleId: formatChronicleId(door, x.observationId),
        })),
        k: a.k,
        po: a.po,
        top: a.top,
        unit: 'seconds',
        alignment: a.alignment,
        codedByBothMs: a.codedByBothMs,
        observedMs: a.observedMs,
      },
    };
  }
  if (r.cutBy !== undefined) {
    const { rate, back, longest, lost, details } = projectInterruptions(
      view,
      category,
      r.cutBy,
      r.tracked ?? [],
    );
    return {
      interruptions: {
        rate,
        back,
        longest,
        lost: details.length ? lost : null,
      },
    };
  }
  if (r.after !== undefined)
    return { after: projectAfter(view, category, r.after) };
  if (r.condition !== undefined)
    return { conditional: projectConditional(view, category, r.condition) };
  return {};
}

/** Seuls les résultats numériques du moteur passent par cette conversion.
 * Les identifiants de critères et de valeurs sont libres. */
function external(door: Door, value: object) {
  return JSON.parse(
    JSON.stringify(value, (key, v) =>
      key === 'observationId' && typeof v === 'number'
        ? formatChronicleId(door, v)
        : v,
    ),
  );
}

export function report(
  door: Door,
  project: Project,
  chronicles: ProjectChronicle[],
  duplicates: ProjectDuplicate[],
  request: Report,
  stats: boolean,
  unreadable: number[] = [],
) {
  const view = stats
    ? compareProject(projectRows(project, chronicles), request.groupBy)
    : analyzeProject(project, chronicles);
  const { protocol, rows } = view;
  const {
    id,
    name,
    revision,
    settings,
    description,
    display,
    criteria,
    links,
  } = project;
  const cid = (n: number) => formatChronicleId(door, n);
  const separate = project.separate?.map((ids) =>
    ids.filter((x) => rows.some((r) => r.observationId === x)).map(cid),
  );
  const groupBy =
    stats && request.groupBy !== undefined ? request.groupBy : project.groupBy;
  const base = {
    projectId: formatProjectId(door, id),
    name,
    revision,
    settings,
    comparison: projectKind({ ...project, groupBy }),
    groupBy,
    warnings: [
      ...projectWarnings(view, duplicates, groupBy !== null),
      ...(unreadable.length
        ? [
            `${unreadable.length} chronicle(s) have an unreadable protocol and are treated as having none. Tell the user to fix or remove them in ActoGraph.`,
          ]
        : []),
    ],
  };
  const members = rows.map(
    ({ source, status, values, secondOf, duration }) => ({
      id: cid(source.id),
      name: source.name,
      status,
      values,
      secondOf: secondOf ? cid(secondOf) : null,
      ...(unreadable.includes(source.id) && { protocolUnreadable: true }),
      ...(stats && status === 'ready' && { duration }),
    }),
  );
  const common = {
    chronicles: members,
    ...(separate?.length && { separate }),
    duplicates: duplicates.map((x) => ({
      sourceId: cid(x.sourceId),
      mergedId: cid(x.mergedId),
      kind: x.kind,
    })),
  };
  if (!stats) {
    const protocolRows = protocol.nodes.map(({ sources, ...node }) => ({
      ...node,
      sources: sources.map(({ observationId, name }) => ({
        chronicleId: cid(observationId),
        name,
      })),
    }));
    return paged(
      { ...base, description, display, links },
      {
        ...common,
        criteria,
        nodes: protocolRows,
        pending: protocol.pending.map((n) => n.key),
        // Comptés à part, peut-être la même chose : même nom depuis un
        // renommage, ou noms et observables proches.
        matches: protocol.matches.map((m) => ({
          kind: m.kind,
          nodes: m.nodes.map((n) => n.key),
        })),
        nameQuestions: projectNameQuestions(view).map((q) => ({
          from: q.nodes.map((n) => n.key),
          to: q.target.key,
          finer: q.split,
          chronicleIds: q.observationIds.map(cid),
        })),
        categories: protocol.categories.map((c) => ({
          key: c.key,
          name: c.name,
          kind: c.kind,
          codes: c.codes.map((n) => ({
            key: n.key,
            name: n.name,
            color: n.color,
          })),
        })),
      },
      request,
    );
  }
  if (
    request.category !== undefined &&
    !protocol.categories.some((x) => x.key === request.category)
  )
    throw new McpToolError(
      'INVALID_INPUT',
      'Use a category key from get_project.',
    );
  const names = new Map(protocol.nodes.map((n) => [n.key, n.name]));
  const marks = landmarks(door, view);
  const groupNames = new Map(view.groups.map((g) => [g.key, g.name]));
  const side = (s: ProjectAnalysis['lines'][number]['rates'][number]) => {
    const values = s.values.flatMap((v) => (v.value === null ? [] : [v.value]));
    return {
      ...s,
      name: groupNames.get(s.key) ?? null,
      min: values.length ? Math.min(...values) : null,
      max: values.length ? Math.max(...values) : null,
    };
  };
  const lines = view.lines
    .filter(
      (l) => request.category === undefined || l.category === request.category,
    )
    // Les durées par chronique sont dans `measurements`.
    .map((l) => ({
      ...l,
      durations: undefined,
      rates: l.rates.map(side),
      shares: l.shares.map(side),
      name: names.get(l.code),
      categoryName: names.get(l.category),
      absentFrom: view.groups
        .filter((g) => !l.rates.some((r) => r.key === g.key))
        .map((g) => g.name),
      landmark: marks.get(l.code) ?? null,
    }));
  const shown = new Set(lines.map((l) => l.code));
  const measurements = view.groups.flatMap((g) =>
    g.items.flatMap((row) =>
      Object.entries(row.metrics)
        .filter(([code]) => shown.has(code))
        .map(([code, metric]) => ({
          chronicleId: cid(row.observationId),
          code,
          ...metric,
          onPercentage:
            row.duration && code.startsWith('oc') ? metric.onPercentage : null,
        })),
    ),
  );
  const advanced = external(door, extra(door, view, request));
  const { after, conditional, ...details } = advanced;
  return paged(
    {
      ...base,
      ...details,
      durationUnit: 'ms',
      smallSample: view.smallSample,
      uneven: view.uneven,
    },
    {
      ...common,
      groups: view.general.map((g, i) => ({ ...g, name: view.groups[i].name })),
      lines: external(door, lines),
      measurements,
      ...(after && { after }),
      ...(conditional && { conditional }),
    },
    request,
  );
}
