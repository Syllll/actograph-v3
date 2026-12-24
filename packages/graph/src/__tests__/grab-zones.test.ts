import { resolveGrabZones, type GrabCandidate } from '../interaction/grab-zones';

const RADIUS = 10;

/** Générateur à graine fixe (mulberry32). */
function seeded(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function touches(a: GrabCandidate, b: GrabCandidate, radius: number): boolean {
  const half = (c: GrabCandidate) => Math.max(radius, c.halfHeight ?? 0);
  return Math.abs(a.x - b.x) <= 2 * radius && Math.abs(a.y - b.y) <= half(a) + half(b);
}

/** Groupes attendus, par parcours exhaustif de toutes les paires. */
function bruteForceGroups(candidates: GrabCandidate[], radius: number): string[][] {
  const seen = new Set<string>();
  const groups: string[][] = [];
  for (const start of candidates) {
    if (seen.has(start.id)) continue;
    seen.add(start.id);
    const group = [start];
    for (let i = 0; i < group.length; i += 1) {
      for (const other of candidates) {
        if (!seen.has(other.id) && touches(group[i], other, radius)) {
          seen.add(other.id);
          group.push(other);
        }
      }
    }
    groups.push(group.map((c) => c.id).sort());
  }
  return groups;
}

describe('resolveGrabZones', () => {
  it('offre les cibles séparées et regroupe de proche en proche celles qui se touchent', () => {
    const zones = resolveGrabZones([
      { id: 'c', x: 135, y: 50 },
      { id: 'a', x: 100, y: 50 },
      { id: 'b', x: 120, y: 50 },
      { id: 'seule', x: 200, y: 50 },
      { id: 'autre-ligne', x: 100, y: 90 },
    ], RADIUS);
    expect(zones.offered.map((c) => c.id)).toEqual(['seule', 'autre-ligne']);
    expect(zones.denseGroups).toEqual([{ ids: ['a', 'b', 'c'], minX: 100, maxX: 135, y: 50 }]);
  });

  it('compte le contact par un bord comme un conflit, pas un pixel de plus', () => {
    const pair = (x: number) => resolveGrabZones([{ id: 'a', x: 0, y: 0 }, { id: 'b', x, y: 0 }], RADIUS);
    expect(pair(20).denseGroups).toHaveLength(1);
    expect(pair(20.5).offered).toHaveLength(2);
  });

  it('tient compte de la hauteur des poignées', () => {
    const zones = resolveGrabZones([
      { id: 'haute', x: 0, y: 0, halfHeight: 40 },
      { id: 'dessous', x: 5, y: 50 },
    ], RADIUS);
    expect(zones.offered).toEqual([]);
    expect(zones.denseGroups).toEqual([{ ids: ['haute', 'dessous'], minX: 0, maxX: 5, y: 25 }]);
  });

  it('sans cible, ne rend rien', () => {
    expect(resolveGrabZones([], RADIUS)).toEqual({ offered: [], denseGroups: [] });
  });

  it('jeux aléatoires : jamais deux zones offertes qui se touchent, chaque cible à une seule place', () => {
    const random = seeded(20261224);
    let offeredTotal = 0;
    let denseTotal = 0;
    for (let round = 0; round < 300; round += 1) {
      const radius = 4 + Math.floor(random() * 20);
      const candidates: GrabCandidate[] = Array.from({ length: Math.floor(random() * 60) }, (_, i) => ({
        id: `m${i}`,
        x: Math.round(random() * 1200),
        // Rangées communes et ordonnées libres mélangées.
        y: random() < 0.7 ? Math.floor(random() * 6) * 40 : random() * 240,
        ...(random() < 0.3 ? { halfHeight: random() * 45 } : {}),
      }));
      const { offered, denseGroups } = resolveGrabZones(candidates, radius);

      const touching = offered.filter((a) => offered.some((b) => a !== b && touches(a, b, radius)));
      expect(touching).toEqual([]);
      const placed = [...offered.map((c) => c.id), ...denseGroups.flatMap((g) => g.ids)];
      expect([...placed].sort()).toEqual(candidates.map((c) => c.id).sort());

      const groups = [...offered.map((c) => [c.id]), ...denseGroups.map((g) => [...g.ids].sort())];
      const byText = (a: string[], b: string[]) => a.join().localeCompare(b.join());
      expect(groups.sort(byText)).toEqual(bruteForceGroups(candidates, radius).sort(byText));
      offeredTotal += offered.length;
      denseTotal += denseGroups.length;
    }
    expect(offeredTotal).toBeGreaterThan(0);
    expect(denseTotal).toBeGreaterThan(0);
  });
});
