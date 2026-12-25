/** Champs communs aux outils d'écriture. */
export const READING_ROWS = {
  type: 'array',
  description:
    'The readings ("relevés"), at most 5,000 per call. Readings at the same time keep this order. Never send start or stop readings: ActoGraph manages them.',
  items: {
    type: 'object',
    properties: {
      time: {
        type: 'string',
        maxLength: 40,
        description:
          'Calendar mode: local clock time with its date, "2026-12-03 09:05" or "2026-12-03 09:05:12" (never compute an offset; after midnight, send the next date). An instant with its offset is accepted; a date alone means noon. Chronometer mode: elapsed time "00:12:30", "750s" or "750000ms".',
      },
      observable: {
        type: 'string',
        description:
          'Name of an observable of the protocol. Case, accents and extra spaces are ignored; a misspelling is refused. Send either "observable" or "comment".',
      },
      category: {
        type: 'string',
        description: 'Category of the observable. Optional: names are unique.',
      },
      comment: {
        type: 'string',
        description:
          'Free text placed on the timeline, never counted in the statistics. Instead of "observable".',
      },
      description: {
        type: 'string',
        description: 'Optional note attached to this reading.',
      },
    },
    required: ['time'],
    additionalProperties: false,
  },
};

export const KIND = {
  type: 'string',
  enum: ['state', 'event'],
  description:
    '"state" ("continue"): exactly one observable at a time, each lasting until the next one (posture, place, task). "event" ("ponctuelle"): points in time without duration (call, alarm).',
};

export const REQUEST_ID = {
  type: 'string',
  description:
    'Your own unique id for this change, 8 to 100 letters, digits, "-", "_" or ".". Use one new id per distinct request, a UUID for example. If the answer is lost, send the same call with the same id: it is applied only once.',
};

export const DRY_RUN = {
  type: 'boolean',
  default: false,
  description:
    'Check everything and return the same report without writing. Rarely useful: a refused call writes nothing, and a call can be undone.',
};

type Properties = Record<string, Record<string, unknown>>;

export const closedObject = (
  properties: Properties,
  required: string[] = [],
) => ({
  type: 'object',
  properties,
  ...(required.length && { required }),
  additionalProperties: false,
});

/** Une opération d'un outil de modification, reconnue à son champ `op`. */
export const operation = (
  op: string,
  description: string,
  properties: Properties,
  required: string[] = [],
) => ({
  description,
  ...closedObject({ op: { type: 'string', enum: [op] }, ...properties }, [
    'op',
    ...required,
  ]),
});

export const operationList = (anyOf: ReturnType<typeof operation>[]) => ({
  type: 'array',
  description:
    'Operations, applied in this order. If one is refused, none is applied.',
  minItems: 1,
  maxItems: 50,
  items: {
    anyOf: [
      ...anyOf,
      // Laisse passer toute autre forme jusqu'à `checkOperations`, qui dit la
      // faute de la bonne opération ; le SDK, lui, les énumérerait toutes.
      {
        type: 'object',
        description: 'Anything else is refused with an explanation.',
      },
    ],
  },
});
