/**
 * Fil d'exécution des calculs sur les grandes chroniques. Ne jamais l'importer :
 * `scripts/build-render.js` en fait un fichier à part, que `read-engine.ts`
 * lance.
 */
import { parentPort, workerData } from 'node:worker_threads';
import { McpToolError } from '../../../contracts/errors';
import type { SnapshotReading } from '../../../contracts/snapshot';
import type { OwnedChronicle } from '../../owned-chronicles';
import { toView } from '../chronicle-view';
import { runReadTask } from '../read-task';
import type { ReadJob, ReadMessage, ReadReply } from './protocol';

const { door, task } = workerData as ReadJob;
let chronicle: OwnedChronicle;
let readings: SnapshotReading[] = [];

function calculate(): ReadReply {
  try {
    const result = runReadTask(
      task,
      toView({ door }, { ...chronicle, readings }),
    );
    return { ok: true, result };
  } catch (error) {
    if (error instanceof McpToolError) {
      const { code, message, details } = error;
      return { ok: false, error: { code, message, details } };
    }
    return {
      ok: false,
      errorName: error instanceof Error ? error.name : typeof error,
    };
  }
}

parentPort?.on('message', (message: ReadMessage) => {
  if (message.type === 'chronicle') {
    chronicle = message.chronicle;
    readings = [];
  } else if (message.type === 'readings') {
    for (const reading of message.readings) readings.push(reading);
  } else {
    const reply = calculate();
    readings = [];
    const content =
      reply.ok && (reply.result as { content?: unknown })?.content;
    if (typeof content !== 'string') {
      parentPort?.postMessage(reply);
      return;
    }
    // Un document peut peser des dizaines de Mo : donné, pas copié.
    const bytes = new TextEncoder().encode(content);
    parentPort?.postMessage(
      {
        ok: true,
        result: { ...(reply as { result: object }).result, content: bytes },
      },
      [bytes.buffer],
    );
  }
});
