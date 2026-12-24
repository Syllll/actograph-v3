import {
  createProtocolExchange,
  createReadingsExchange,
  exchangeDocumentToTable,
  ExchangeParseError,
  ObservationModeEnum,
  serializeDelimitedText,
} from '@actograph/core';
import { buildChronicExport } from '@core/observations/services/observation/build-export';
import { McpToolError } from '../../contracts/errors';
import {
  assertProtocolReadable,
  ChronicleView,
  toCoreReadings,
} from './chronicle-view';
import type { ProducedDocument } from './deliver';
import { computeStatistics, StatisticsRow } from './statistics';
import { formatDuration } from './times';

export const EXPORT_FORMATS = [
  'jchronic',
  'readings_table',
  'protocol_table',
  'statistics_table',
] as const;
export type ExportFormat = typeof EXPORT_FORMATS[number];

const ADVICE: Record<ExportFormat, string> = {
  jchronic:
    'Tell the user to export this chronicle from ActoGraph itself (Export, .jchronic). To read its content here, use get_chronicle and get_readings.',
  readings_table:
    'Use get_readings with format "csv", which returns the readings by pages, or tell the user to export the readings from ActoGraph itself.',
  protocol_table:
    'Use get_chronicle, or tell the user to export the protocol from ActoGraph itself.',
  statistics_table:
    'Use get_statistics with "categories" to get the categories one by one.',
};

/** Le document que produirait l'application pour cette chronique. */
export function exportDocument(
  view: ChronicleView,
  format: ExportFormat,
  delimiter: string,
  now: Date,
): ProducedDocument {
  const base = fileBase(view.chronicle.name, now);
  const advice = ADVICE[format];
  if (format === 'jchronic') {
    return {
      name: `${base}.jchronic`,
      mime: 'application/json',
      // Même mise en forme que le fichier écrit par l'application.
      text: JSON.stringify(jchronicOf(view), null, 2),
      advice,
    };
  }
  const table =
    format === 'statistics_table'
      ? statisticsTable(view)
      : exchangeTable(view, format);
  const tab = delimiter === '\t';
  return {
    name: `${base}_${format.replace('_table', '')}.${tab ? 'tsv' : 'csv'}`,
    mime: tab ? 'text/tab-separated-values' : 'text/csv',
    text: serializeDelimitedText(table, delimiter),
    advice,
  };
}

/** Règle de nom des fichiers `.jchronic` de l'application. */
function fileBase(name: string, now: Date): string {
  const safe = name
    .replace(/[^a-z0-9]/gi, '_')
    .toLowerCase()
    .substring(0, 50);
  return `${safe}_${now.toISOString().slice(0, 10)}`;
}

/**
 * Sans `videoPath` : le chargeur ne le donne pas, parce qu'il décrit le poste
 * de l'utilisateur. C'est le seul écart avec le fichier de l'application.
 */
function jchronicOf(view: ChronicleView) {
  const { chronicle } = view;
  return buildChronicExport({
    name: chronicle.name,
    description: chronicle.description,
    mode: chronicle.storedMode as ObservationModeEnum | null,
    meta: chronicle.meta,
    createdAt: chronicle.createdAt,
    updatedAt: chronicle.updatedAt,
    protocol: chronicle.protocol,
    readings: toCoreReadings(chronicle),
  });
}

/** Tableaux réimportables par l'application. */
function exchangeTable(view: ChronicleView, format: ExportFormat): string[][] {
  if (format === 'protocol_table') assertProtocolReadable(view);
  try {
    return exchangeDocumentToTable(
      format === 'readings_table'
        ? createReadingsExchange(
            view.readings,
            view.chronicle.mode as ObservationModeEnum,
          )
        : createProtocolExchange(view.items),
    );
  } catch (error) {
    if (!(error instanceof ExchangeParseError)) throw error;
    const codes = [...new Set(error.diagnostics.map(({ code }) => code))];
    throw new McpToolError(
      'EXPORT_REFUSED',
      `ActoGraph cannot write this table because the chronicle holds data the format does not accept (${codes.join(
        ', ',
      )}). The application would refuse it too. Export the .jchronic instead, or use get_readings.`,
    );
  }
}

function statisticsTable(view: ChronicleView): string[][] {
  const general = computeStatistics(view, { kind: 'general' });
  const detail = computeStatistics(view, { kind: 'category' });
  // Un tableau lu seul doit dire qu'il est provisoire.
  const status = general.summary.provisional ? ['provisional'] : [];
  const line = (row: StatisticsRow) => [
    protect(row.category),
    protect(row.observable ?? ''),
    row.kind,
    row.durationMs === null ? '' : formatDuration(row.durationMs),
    row.durationMs === null ? '' : String(row.durationMs),
    row.percent === null ? '' : String(row.percent),
    String(row.count),
    ...status,
  ];
  const { observationDurationMs, pauseDurationMs, pauses, pauseCount } =
    general.summary;
  const total = (label: string, ms: number, count: string) => [
    label,
    '',
    'total',
    formatDuration(ms),
    String(ms),
    '',
    count,
    ...status,
  ];
  return [
    [
      'category',
      'observable',
      'kind',
      'duration',
      'duration_ms',
      'percent',
      'count',
      ...status.map(() => 'status'),
    ],
    total('observation', Number(observationDurationMs), ''),
    ...(pauseCount
      ? [
          total(
            `pauses (${String(pauses)})`,
            Number(pauseDurationMs),
            String(pauseCount),
          ),
        ]
      : []),
    // Observable vide : la ligne de la catégorie entière. Les lignes suivent
    // l'ordre du protocole, où deux catégories peuvent porter le même nom.
    ...general.rows.flatMap((row, index) => [
      line(row),
      ...detail.rows
        .splice(
          0,
          view.categories[index].observables.filter(({ stateEnd }) => !stateEnd)
            .length,
        )
        .map(line),
    ]),
  ];
}

/**
 * Un nom qui commence comme une formule serait exécuté par un tableur. Même
 * protection que les tableaux d'échange : une apostrophe devant.
 */
const protect = (text: string) =>
  /^\s*[=+\-@\t\r]/.test(text) ? `'${text}` : text;
