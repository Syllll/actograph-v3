import { onBeforeUnmount, shallowReactive, shallowRef } from 'vue';
import type { GraphHostFrame, GraphHostRow, HostRow, measureHostRow } from '@actograph/graph';
import { compareReadingsByTime, type IObservation, type IReading, type ProjectChronicle, type ProjectDisplay, type ProjectRow } from '@actograph/core';
import { observationService } from '@services/observations/index.service';
import type { ChronicleDisplay } from './chronicle';
import { position, type axis } from './layout';

type Scale = ReturnType<typeof axis>;
export interface DrawnChronicle {
  key: string;
  /** Null: nothing to draw. */
  graph: GraphHostRow | null;
  failed?: boolean;
}

/** Readings are read once per chronicle, when its graph first comes into view. */
const readings = new WeakMap<ProjectChronicle, Promise<IReading[]>>();
function readingsOf(source: ProjectChronicle) {
  let found = readings.get(source);
  if (!found) {
    found = observationService
      .findOne(source.id, { includes: ['readings'] })
      .then((o) => ((o.readings ?? []) as unknown as IReading[]).sort(compareReadingsByTime));
    found.catch(() => readings.delete(source));
    readings.set(source, found);
  }
  return found;
}

/** Time of the frame edges for one chronicle, in real time. */
function frameOf(row: ProjectRow, base: ProjectDisplay['base'], scale: Scale): GraphHostFrame {
  const shift = (row.source.startMs ?? 0) - (position(row, base, 0) ?? 0);
  return {
    left: scale.left,
    right: scale.right,
    startMs: scale.startMs + shift,
    endMs: scale.endMs + shift,
  };
}

/** Graphs of the chronicles of a project, drawn by the engine of the Graph page. */
export function useChronicleGraphs() {
  const engine = shallowRef<{ HostRow: typeof HostRow; measureHostRow: typeof measureHostRow }>();
  const failed = shallowRef(false);
  const drawn = shallowReactive(new Map<number, DrawnChronicle>());
  let host: HostRow | undefined;
  let gone = false;
  let request = 0;
  const load = import('@actograph/graph').then(
    (module) => {
      engine.value = module;
    },
    () => {
      failed.value = true;
    }
  );

  /** Names of its lines and height, without reading its data. */
  const sizes = new WeakMap<ProjectChronicle, { key: string; size: ReturnType<typeof measureHostRow> }>();
  function size(row: ProjectRow, display: ChronicleDisplay, settings: string, height: number) {
    const known = sizes.get(row.source);
    if (known?.key === settings) return known.size;
    const found = engine.value!.measureHostRow(display.graph(row), height);
    sizes.set(row.source, { key: settings, size: found });
    return found;
  }

  /** Its height at another scale, not kept. */
  const bottomAt = (row: ProjectRow, display: ChronicleDisplay, height: number) =>
    engine.value!.measureHostRow(display.graph(row), height).bottom;

  // One engine, one chronicle at a time. A newer request takes over between two.
  let queue: Promise<unknown> = Promise.resolve();
  const sources = new WeakMap<ProjectChronicle, number>();
  let nextSource = 0;
  function draw(
    rows: ProjectRow[],
    options: {
      base: ProjectDisplay['base'];
      scale: Scale;
      display: ChronicleDisplay;
      settings: string;
      /** Of its own height: 1, or less. */
      height: number;
    }
  ) {
    const id = ++request;
    const run = queue.then(async () => {
      await load;
      if (!engine.value) throw new Error('graph engine');
      const { base, scale, display, settings, height } = options;
      for (const [i, row] of rows.entries()) {
        const { source } = row;
        if (!sources.has(source)) sources.set(source, ++nextSource);
        const frame = frameOf(row, base, scale);
        const key = JSON.stringify([sources.get(source), frame, settings]);
        const before = drawn.get(row.observationId);
        if (before?.key === key && !before.failed) continue;
        let graph: GraphHostRow | null = null;
        let error = false;
        try {
          // The next ones are fetched meanwhile.
          for (const next of rows.slice(i, i + 4)) void readingsOf(next.source).catch(() => undefined);
          const observation: IObservation = { ...display.graph(row), readings: await readingsOf(source) };
          if (gone || id !== request) return false;
          host ??= new engine.value.HostRow();
          graph = await host.draw(observation, frame, 'c' + row.observationId, height);
        } catch (e) {
          console.warn('[project-graph] chronicle not drawn', e);
          error = true;
          host?.destroy();
          host = undefined;
        }
        if (gone) return false;
        // Kept even when a newer request waits: scrolling must not discard every drawing.
        drawn.set(row.observationId, { key, graph, failed: error });
        if (id !== request) return false;
      }
      return true;
    });
    queue = run.catch(() => undefined);
    return run;
  }
  onBeforeUnmount(() => {
    gone = true;
    void queue.finally(() => host?.destroy());
  });
  return { engine, failed, drawn, size, bottomAt, draw };
}
