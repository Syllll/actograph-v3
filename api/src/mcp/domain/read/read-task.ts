import type { ChronicleView } from './chronicle-view';
import { describeChronicle } from './describe-chronicle';
import {
  ExportedChronicle,
  exportDocument,
  ExportFormat,
} from './export-document';
import {
  ChronicleStatistics,
  computeStatistics,
  StatisticsRequest,
} from './statistics';

/**
 * Calculs qui lisent toute une chronique. Les mêmes fonctions servent sur place,
 * pour une petite chronique, et dans un fil pour une grande.
 */
export type ReadTask =
  | { kind: 'describe'; now: Date }
  | { kind: 'statistics'; request: StatisticsRequest }
  | { kind: 'export'; format: ExportFormat; delimiter: string; now: Date };

export interface ReadResults {
  describe: Record<string, unknown>;
  statistics: ChronicleStatistics;
  export: ExportedChronicle;
}

export type ResultOf<T extends ReadTask> = ReadResults[T['kind']];

export function runReadTask<T extends ReadTask>(
  task: T,
  view: ChronicleView,
): ResultOf<T>;
export function runReadTask(task: ReadTask, view: ChronicleView): unknown {
  switch (task.kind) {
    case 'describe':
      return describeChronicle(view, task.now);
    case 'statistics':
      return computeStatistics(view, task.request);
    case 'export':
      return exportDocument(view, task.format, task.delimiter, task.now);
  }
}
