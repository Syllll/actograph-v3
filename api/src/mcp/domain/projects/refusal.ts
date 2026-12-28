import {
  MAX_GRAPH_FRIEZE_HEIGHT,
  MIN_GRAPH_FRIEZE_HEIGHT,
  PROJECT_GRAPH_SCALE_MIN,
  ProjectData,
  projectColor,
  projectName,
} from '@actograph/core';

const FIELDS =
  'name description add remove criteria groupBy assignments session separate ungrouped order settings display link split'.split(
    ' ',
  );
const DISPLAY = 'base height friezeHeight scale colors categories'.split(' ');
const ID = /^[a-zA-Z0-9_-]{1,80}$/;
const MAX_LISTED = 40;

/** Dit quand le modèle partagé refuse sans que la cause soit retrouvée ici. */
export const UNEXPLAINED_REFUSAL =
  'This change to the project was refused. Check the operation against actograph_guide, topic "projects", and use the ids and keys read in get_project.';

type Fields = Record<string, unknown>;
const isRecord = (value: unknown): value is Fields =>
  !!value && typeof value === 'object' && !Array.isArray(value);
const stray = (value: Fields, allowed: string[]) =>
  Object.keys(value).find((key) => !allowed.includes(key));
const whole = (value: unknown, min: number, max: number) =>
  Number.isInteger(value) &&
  (value as number) >= min &&
  (value as number) <= max;
const text = (value: unknown, max: number) =>
  typeof value === 'string' && !!value.trim() && value.length <= max;
const quoted = (values: string[]) => values.map((v) => `"${v}"`).join(', ');

function display(value: unknown): string | null {
  if (value === undefined) return null;
  const whole_block =
    'display replaces the whole display: send every field of "display" as read in get_project, changed where needed.';
  if (!isRecord(value)) return whole_block;
  const unknown = stray(value, DISPLAY);
  if (unknown)
    return `Unknown field "${unknown}" in display. It takes: ${DISPLAY.join(
      ', ',
    )}.`;
  const { base, height, friezeHeight, scale, colors, categories } = value;
  if (
    (base !== 'start' && base !== 'clock') ||
    !whole(height, 12, 60) ||
    !isRecord(colors) ||
    !isRecord(categories)
  )
    return `${whole_block} base is "start" or "clock", height a whole number from 12 to 60, colors and categories are objects ({} when nothing is chosen).`;
  if (scale !== undefined && !whole(scale, PROJECT_GRAPH_SCALE_MIN, 100))
    return `display.scale is a whole number from ${PROJECT_GRAPH_SCALE_MIN} to 100 (100: the full height).`;
  if (
    friezeHeight !== undefined &&
    !whole(friezeHeight, MIN_GRAPH_FRIEZE_HEIGHT, MAX_GRAPH_FRIEZE_HEIGHT)
  )
    return `display.friezeHeight is a whole number from ${MIN_GRAPH_FRIEZE_HEIGHT} to ${MAX_GRAPH_FRIEZE_HEIGHT}. Omit it so that each chronicle keeps its own.`;
  if (
    Object.values(colors).some(
      (color) => typeof color !== 'string' || !projectColor.test(color),
    )
  )
    return 'display.colors maps an observable key to a colour written #RRGGBB.';
  if (
    Object.values(categories).some(
      (view) =>
        !isRecord(view) ||
        stray(view, ['visible', 'mode', 'imposed']) ||
        typeof view.visible !== 'boolean' ||
        (view.mode !== 'normal' && view.mode !== 'frieze') ||
        (view.imposed !== undefined && view.imposed !== true),
    )
  )
    return 'display.categories maps a category key to {"visible": true or false, "mode": "normal" or "frieze"}, plus "imposed": true to apply the mode to all chronicles.';
  return null;
}

/** Doublon d'identifiant ou de nom, comme le modèle les compare. */
function shared(labels: Fields[]): string | null {
  const ids = new Set<unknown>();
  const names = new Set<string>();
  for (const { id, name } of labels) {
    const key = projectName(name as string);
    if (ids.has(id)) return id as string;
    if (names.has(key)) return name as string;
    ids.add(id);
    names.add(key);
  }
  return null;
}

function criteria(value: unknown): string | null {
  if (value === undefined) return null;
  const shape =
    'a criterion is {"id", "name", "values": [{"id", "name"}]}, without other fields. Ids use letters, digits, "-" and "_"; names have 1 to 256 characters.';
  if (!Array.isArray(value))
    return `criteria is the whole list of criteria: ${shape}`;
  const label = (item: unknown, keys: string[]): item is Fields =>
    isRecord(item) &&
    !stray(item, keys) &&
    typeof item.id === 'string' &&
    ID.test(item.id) &&
    text(item.name, 256);
  for (const [i, criterion] of value.entries()) {
    if (
      !label(criterion, ['id', 'name', 'values']) ||
      !Array.isArray(criterion.values) ||
      !criterion.values.every((group) => label(group, ['id', 'name']))
    )
      return `criteria[${i}]: ${shape}`;
    const twice = shared(criterion.values as Fields[]);
    if (twice !== null)
      return `criteria[${i}].values: two groups share the id or the name "${twice}".`;
  }
  const twice = shared(value as Fields[]);
  return twice === null
    ? null
    : `criteria: two criteria share the id or the name "${twice}".`;
}

/**
 * Le modèle partagé refuse un changement sans dire pourquoi : son message est
 * écrit pour une personne devant un formulaire. La cause la plus probable est
 * retrouvée ici, pour que l'assistant corrige son envoi au lieu de deviner.
 * Chaque phrase reprend un contrôle du modèle et n'est donnée que si ce
 * contrôle échoue. `null` : cause non retrouvée.
 *
 * @param op l'opération refusée, identifiants de chroniques déjà lus
 * @param project le projet avant cette opération
 */
export function refusalReason(
  op: Fields,
  project: ProjectData,
  chronicleId: (id: number) => string,
): string | null {
  if (!Object.keys(op).length)
    return `An operation needs at least one field: ${FIELDS.join(', ')}.`;
  const unknown = stray(op, FIELDS);
  if (unknown)
    return `Unknown field "${unknown}". An operation takes: ${FIELDS.join(
      ', ',
    )}.`;
  if ('name' in op && !text(op.name, 256))
    return 'name is a text of 1 to 256 characters.';
  if (
    'ungrouped' in op &&
    !['duo', 'none', null].includes(op.ungrouped as string | null)
  )
    return 'ungrouped is "duo", "none" or null.';
  if (
    'settings' in op &&
    !(
      isRecord(op.settings) &&
      !stray(op.settings, ['includePauses', 'includeSessionGaps']) &&
      typeof op.settings.includePauses === 'boolean' &&
      typeof op.settings.includeSessionGaps === 'boolean'
    )
  )
    return 'settings replaces both values: {"includePauses": true or false, "includeSessionGaps": true or false}.';
  if (op.link !== undefined && op.split !== undefined)
    return 'Send link and split in two operations.';
  const shown = display(op.display) ?? criteria(op.criteria);
  if (shown) return shown;

  // Les chroniques du projet une fois `remove` et `add` appliqués.
  const list = (key: string) =>
    Array.isArray(op[key]) ? (op[key] as number[]) : [];
  for (const key of ['add', 'remove', 'order']) {
    const twice = list(key).find((id, i, all) => all.indexOf(id) !== i);
    if (twice !== undefined) return `${key} lists ${chronicleId(twice)} twice.`;
  }
  const before = project.members.map((member) => member.observationId);
  const absent = list('remove').find((id) => !before.includes(id));
  if (absent !== undefined)
    return `${chronicleId(
      absent,
    )} is not in the project, so it cannot be removed.`;
  const present = list('add').find((id) => before.includes(id));
  if (present !== undefined)
    return `${chronicleId(present)} is already in the project.`;
  const members = [
    ...before.filter((id) => !list('remove').includes(id)),
    ...list('add'),
  ];
  const order = list('order');
  if (
    op.order !== undefined &&
    (order.length !== members.length ||
      order.some((id) => !members.includes(id)))
  ) {
    const listed = members.slice(0, MAX_LISTED).map(chronicleId).join(', ');
    const more = members.length - MAX_LISTED;
    return `order must list every chronicle of the project exactly once, after add and remove: ${listed}${
      more > 0 ? ` and ${more} more` : ''
    }.`;
  }

  // Les comparaisons une fois `criteria` appliqué.
  const groups = new Map(
    ((op.criteria as ProjectData['criteria']) ?? project.criteria).map(
      (criterion) => [criterion.id, criterion.values.map((group) => group.id)],
    ),
  );
  const known = groups.size
    ? `the id of a criterion of this project (${quoted([...groups.keys()])})`
    : 'the id of a criterion: this project has none yet, send criteria in the same operation';
  if (
    op.groupBy !== undefined &&
    op.groupBy !== null &&
    !groups.has(op.groupBy as string)
  )
    return `groupBy is null or ${known}.`;
  if (op.assignments !== undefined) {
    if (!Array.isArray(op.assignments))
      return 'assignments is a list of {"observationId", "values"}.';
    const seen = new Set<unknown>();
    for (const [i, change] of op.assignments.entries()) {
      const at = `assignments[${i}]`;
      if (
        !isRecord(change) ||
        stray(change, ['observationId', 'values', 'secondOf'])
      )
        return `${at}: an assignment is {"observationId", "values": {criterion id: group id}}.`;
      const id = change.observationId as number;
      if (!members.includes(id))
        return `${at}: ${chronicleId(
          id,
        )} is not in the project. Put it in "add" first.`;
      if (seen.has(id))
        return `${at}: ${chronicleId(id)} is listed twice in assignments.`;
      seen.add(id);
      if (change.values === undefined) continue;
      if (!isRecord(change.values))
        return `${at}.values is an object: {criterion id: group id}. {} leaves the chronicle without a group.`;
      for (const [criterion, group] of Object.entries(change.values)) {
        const of = groups.get(criterion);
        if (!of) return `${at}.values: "${criterion}" must be ${known}.`;
        if (!of.includes(group as string))
          return `${at}.values: "${group}" is not a group of "${criterion}". Its groups: ${quoted(
            of,
          )}.`;
      }
    }
  }
  return null;
}
