import { ANNOTATIONS_META_KEY } from '@actograph/core';
import {
  ChronicleSnapshotV1,
  contentHash,
  sameDisplay,
  withDisplayOf,
} from './snapshot';

const items = (change: Record<string, unknown> = {}) =>
  JSON.stringify([
    {
      id: 'c1',
      type: 'category',
      name: 'Posture',
      action: 'continuous',
      order: 0,
      graphPreferences: { color: '#112233' },
      children: [{ id: 'o1', type: 'observable', name: 'Assis', order: 0 }],
      ...change,
    },
  ]);

const base = (): ChronicleSnapshotV1 => ({
  version: 1,
  observation: {
    name: 'Marche',
    description: null,
    mode: 'calendar',
    type: 'normal',
    meta: { timeZone: 'Europe/Paris', uiScale: 1, chronicleType: 'direct' },
  },
  protocol: { name: 'P', description: null, items: items() },
  activityGraph: { name: 'G', description: null },
  readings: [
    {
      id: 1,
      type: 'start',
      name: null,
      description: null,
      dateTime: '2026-12-01T10:00:00.000Z',
      sortOrder: 0,
      tempId: null,
    },
    {
      id: 2,
      type: 'data',
      name: 'Assis',
      description: null,
      dateTime: '2026-12-01T10:00:00.000Z',
      sortOrder: 1,
      tempId: 't',
    },
  ],
});

/** Vrai si la modification change l'empreinte. */
function changes(edit: (snapshot: any) => void): boolean {
  const edited = base();
  edit(edited);
  return contentHash(edited) !== contentHash(base());
}

describe('contentHash', () => {
  it.each<[string, (s: any) => void]>([
    ['colour', (s) => (s.protocol.items = items({ graphPreferences: {} }))],
    [
      'mobile line width',
      (s) => (s.protocol.items = items({ meta: { graphStrokeWidth: 4 } })),
    ],
    ['UI scale', (s) => (s.observation.meta.uiScale = 1.5)],
    ['zoom', (s) => (s.observation.meta.graphTimeRange = { start: 1, end: 2 })],
    ['axis font', (s) => (s.observation.meta.graphXAxisFontSize = 18)],
    ['readings view', (s) => (s.observation.meta.readingsView = 'ranges')],
    ['interface', (s) => (s.observation.meta.interface = 'atelier')],
    ['graph name', (s) => (s.activityGraph = null)],
    ['removed meta key', (s) => (s.observation.meta.annotations = null)],
    ['temporary id', (s) => (s.readings[1].tempId = null)],
    ['row order', (s) => s.readings.reverse()],
    [
      'meta key order',
      (s) =>
        (s.observation.meta = Object.fromEntries(
          Object.entries(s.observation.meta).reverse(),
        )),
    ],
    [
      'emptied annotations',
      (s) =>
        (s.observation.meta[ANNOTATIONS_META_KEY] = { version: 1, items: [] }),
    ],
  ])('ignores a display change: %s', (_name, edit) => {
    expect(changes(edit)).toBe(false);
  });

  it.each<[string, (s: any) => void]>([
    ['name', (s) => (s.observation.name = 'Course')],
    ['description', (s) => (s.observation.description = 'x')],
    ['mode', (s) => (s.observation.mode = 'chronometer')],
    ['reading name', (s) => (s.readings[1].name = 'Debout')],
    ['reading note', (s) => (s.readings[1].description = 'note')],
    ['reading type', (s) => (s.readings[1].type = 'stop')],
    ['reading time', (s) => (s.readings[1].dateTime = '2026-12-01T10:00:01Z')],
    ['reading position', (s) => (s.readings[1].sortOrder = 5)],
    ['reading removed', (s) => s.readings.pop()],
    ['category name', (s) => (s.protocol.items = items({ name: 'Lieu' }))],
    [
      'category kind',
      (s) => (s.protocol.items = items({ action: 'discrete' })),
    ],
    ['observable removed', (s) => (s.protocol.items = items({ children: [] }))],
    [
      'category group',
      (s) => (s.protocol.items = items({ meta: { group: 'G' } })),
    ],
    ['protocol removed', (s) => (s.protocol = null)],
    ['time zone', (s) => (s.observation.meta.timeZone = 'Asia/Tokyo')],
    ['chronicle type', (s) => (s.observation.meta.chronicleType = 'manual')],
    [
      'original readings',
      (s) => (s.observation.meta.originalReadings = { v: 1 }),
    ],
    [
      'annotation',
      (s) =>
        (s.observation.meta[ANNOTATIONS_META_KEY] = {
          version: 1,
          items: [{ id: 'a' }],
        }),
    ],
    [
      'summary without annotations',
      (s) =>
        (s.observation.meta[ANNOTATIONS_META_KEY] = {
          v: 1,
          items: [],
          summary: 'Matin calme',
        }),
    ],
    [
      'legend without annotations',
      (s) =>
        (s.observation.meta[ANNOTATIONS_META_KEY] = {
          v: 1,
          items: [],
          legend: { colors: { blue: 'Calme' } },
        }),
    ],
    ['unknown meta key', (s) => (s.observation.meta.futureKey = 1)],
  ])('sees a content change: %s', (_name, edit) => {
    expect(changes(edit)).toBe(true);
  });

  it('keeps the hash when an old Parcours chronicle changes interface', () => {
    const before = base();
    before.observation.meta = { interface: 'parcours' };
    const after = base();
    after.observation.meta = { interface: 'full', chronicleType: 'parcours' };
    expect(contentHash(after)).toBe(contentHash(before));
  });

  it('accepts an unreadable protocol', () => {
    expect(changes((s) => (s.protocol.items = '{'))).toBe(true);
  });
});

describe('withDisplayOf', () => {
  const shown = () => {
    const current: any = base();
    current.observation.meta = {
      ...current.observation.meta,
      uiScale: 1.5,
      graphTimeRange: { start: 1, end: 2 },
      futureKey: 'current',
    };
    current.protocol.items = items({
      name: 'Renamed',
      graphPreferences: { color: '#abcdef' },
    });
    return current;
  };

  it('takes the display of the current state, and the content of the old one', () => {
    const merged = withDisplayOf(base(), shown());
    expect(contentHash(merged)).toBe(contentHash(base()));
    expect(merged.observation.meta).toEqual({
      ...(base().observation.meta as object),
      uiScale: 1.5,
      graphTimeRange: { start: 1, end: 2 },
    });
    expect(JSON.parse(merged.protocol?.items ?? '')).toMatchObject([
      { name: 'Posture', graphPreferences: { color: '#abcdef' } },
    ]);
  });

  it('keeps an unreadable protocol as it was', () => {
    const damaged: any = base();
    damaged.protocol.items = '{';
    expect(withDisplayOf(damaged, shown()).protocol?.items).toBe('{');
  });

  it('knows whether the display differs', () => {
    expect(sameDisplay(base(), base())).toBe(true);
    expect(sameDisplay(base(), shown())).toBe(false);
    const renamed = base();
    renamed.observation.name = 'Course';
    renamed.readings = [];
    expect(sameDisplay(base(), renamed)).toBe(true);
  });
});
