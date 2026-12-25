import type { McpToolDefinition } from '../../contracts/tool';
import {
  BACKGROUND_PATTERNS,
  DISPLAY_MODES,
} from '../../domain/write/display-settings';
import {
  declaredBasis,
  editProtocol,
  EditProtocolInput,
} from '../../domain/write/edit-protocol';
import { checkOperations } from '../../domain/write/operation-check';
import { CONFIRMATION_TICKET } from './delete-chronicles.tool';
import {
  closedObject,
  DRY_RUN,
  GROUP,
  KIND,
  operation,
  operationList,
  protocolBasis,
  REQUEST_ID,
} from './reading-schema';

const TEXT = { type: 'string' };
const TARGET = {
  category: {
    type: 'string',
    description: 'Name or id of the category. Alone: the category itself.',
  },
  observable: {
    type: 'string',
    description:
      'Name or id of the observable. "category" is then only needed when two observables have the same name.',
  },
};
const POSITION = {
  type: 'integer',
  minimum: 0,
  description:
    'Place among its neighbours, from 0, like "order" in get_chronicle. Default: last.',
};
const GROUP_NAME = {
  type: 'string',
  description: 'Exact name of an existing group, from get_chronicle.',
};

const OPERATIONS = [
  operation(
    'addCategory',
    'Add a category.',
    {
      name: TEXT,
      kind: KIND,
      description: TEXT,
      group: GROUP,
      observables: {
        type: 'array',
        items: {
          anyOf: [
            TEXT,
            closedObject({ name: TEXT, description: TEXT }, ['name']),
          ],
        },
      },
      position: POSITION,
    },
    ['name', 'kind'],
  ),
  operation(
    'addObservable',
    'Add an observable to a category.',
    {
      category: TEXT,
      name: TEXT,
      description: TEXT,
      position: POSITION,
    },
    ['category', 'name'],
  ),
  operation(
    'rename',
    'Rename a category, or an observable with its readings.',
    { ...TARGET, to: TEXT },
    ['to'],
  ),
  operation(
    'move',
    'Change the place of a category or an observable, or put an observable in another category of the same kind.',
    { ...TARGET, position: POSITION, toCategory: TEXT },
  ),
  operation(
    'remove',
    'Remove a category with its observables, or one observable.',
    {
      ...TARGET,
      readings: {
        type: 'string',
        enum: ['refuse', 'delete', 'reassign'],
        default: 'refuse',
        description:
          'Its readings, if any. "refuse": refuse the call and say how many. "delete": remove them. "reassign": give them to "reassignTo".',
      },
      reassignTo: {
        type: 'string',
        description: 'With "reassign": the observable that takes them.',
      },
    },
  ),
  operation(
    'setDisplay',
    'Change how the graph draws a category or an observable; the readings do not change.',
    {
      ...TARGET,
      color: {
        type: 'string',
        maxLength: 60,
        description: '"#rrggbb" or a CSS colour name.',
      },
      strokeWidth: { type: 'number', minimum: 1, maximum: 10 },
      backgroundPattern: { type: 'string', enum: BACKGROUND_PATTERNS },
      showLabel: {
        type: 'boolean',
        description: 'Name written inside a frieze.',
      },
      displayMode: {
        type: 'string',
        enum: DISPLAY_MODES,
        description:
          'Category only. States: "normal" (lines), "background" ("arrière-plan") or "frieze" ("frise"). Events: "normal" or "verticalLine" ("trait vertical").',
      },
      visible: { type: 'boolean', description: 'Category only.' },
      targetCategory: {
        type: ['string', 'null'],
        description:
          'With "background" or "verticalLine": draw it over this category only; null: over the whole graph.',
      },
      targetGroup: {
        type: ['string', 'null'],
        description: 'Same, over a group of categories.',
      },
    },
  ),
  operation(
    'setKind',
    'Turn a category of states into events, or the reverse. This changes its statistics.',
    { category: TEXT, kind: KIND },
    ['category', 'kind'],
  ),
  operation(
    'setGroup',
    'Put a category in a group of categories, or take it out. A group whose last category leaves disappears.',
    {
      category: TEXT,
      group: {
        type: ['string', 'null'],
        description:
          'Exact name of the group; created, after the others, if it does not exist. null: no group.',
      },
    },
    ['category', 'group'],
  ),
  operation(
    'editGroup',
    'Rename a group, move it among the groups, or show or hide its title on the graph. Send at least one of "to", "position" and "showTitle".',
    {
      group: GROUP_NAME,
      to: {
        type: 'string',
        description:
          'New name. The name of another group merges the two into that one.',
      },
      position: {
        type: 'integer',
        minimum: 0,
        description:
          'Place among the groups, from 0, like the order of "groups" in get_chronicle.',
      },
      showTitle: { type: 'boolean' },
    },
    ['group'],
  ),
  operation(
    'removeGroup',
    'Dissolve a group: its categories, observables and readings are kept, without a group.',
    { group: GROUP_NAME },
    ['group'],
  ),
];

export const editProtocolTool: McpToolDefinition<EditProtocolInput> = {
  name: 'edit_protocol',
  title: 'Edit the protocol',
  description:
    'Changes the protocol ("protocole") of a chronicle: its categories ("catégories"), its observables ("observables"), its groups of categories ("groupes", or "grandes catégories") and how the graph draws them. Send all the changes of one request as "operations" of one call: they are applied in order, all or none, and undone together with undo. A new category is decided with the user: "addCategory" is refused without "protocolBasis". Renaming an observable also renames its readings, so nothing is lost. Removing one that has readings is refused unless you say what to do with them: ask the user. If the call is refused, nothing changed and "details.problems" lists every error. Read "warnings" afterwards. If the answer has status "confirmation_required", most of the chronicle would be removed: show "sayToUser" to the user and wait for an explicit yes.',
  inputSchema: {
    type: 'object',
    properties: {
      chronicleId: {
        type: 'string',
        maxLength: 40,
        description: 'Chronicle id, as returned by list_chronicles.',
      },
      operations: operationList(OPERATIONS),
      protocolBasis: protocolBasis('with "addCategory"'),
      requestId: REQUEST_ID,
      dryRun: DRY_RUN,
      confirmationTicket: CONFIRMATION_TICKET,
    },
    required: ['chronicleId', 'operations'],
    additionalProperties: false,
  },
  annotations: {
    readOnlyHint: false,
    destructiveHint: true,
    idempotentHint: false,
    openWorldHint: false,
  },
  kind: 'write',
  async handler(ctx, input, deps) {
    checkOperations(
      input.operations,
      OPERATIONS,
      declaredBasis(input).problems,
    );
    return { structured: await editProtocol(ctx, input, deps) };
  },
};
