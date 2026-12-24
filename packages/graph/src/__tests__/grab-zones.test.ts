import { findCrowdedTargets, type GrabCandidate } from '../interaction/grab-zones';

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

describe('findCrowdedTargets', () => {
  const crowded = (candidates: GrabCandidate[], radius = RADIUS) =>
    [...findCrowdedTargets(candidates, radius)].sort();

  it('désactive toutes les cibles qui se touchent, sur une même ligne seulement', () => {
    expect(crowded([
      { id: 'c', x: 135, y: 50 },
      { id: 'a', x: 100, y: 50 },
      { id: 'b', x: 120, y: 50 },
      { id: 'seule', x: 200, y: 50 },
      { id: 'autre-ligne', x: 100, y: 90 },
    ])).toEqual(['a', 'b', 'c']);
  });

  it('compte le contact par un bord comme un conflit, pas un pixel de plus', () => {
    const pair = (x: number) => crowded([{ id: 'a', x: 0, y: 0 }, { id: 'b', x, y: 0 }]);
    expect(pair(20)).toEqual(['a', 'b']);
    expect(pair(20.5)).toEqual([]);
  });

  it('tient compte de la hauteur des poignées', () => {
    expect(crowded([
      { id: 'haute', x: 0, y: 0, halfHeight: 40 },
      { id: 'dessous', x: 5, y: 50 },
    ])).toEqual(['dessous', 'haute']);
  });

  it('sans cible, ne rend rien', () => {
    expect(crowded([])).toEqual([]);
  });

  it('jeux aléatoires : exactement les cibles qui en touchent une autre', () => {
    const random = seeded(42);
    let crowdedTotal = 0;
    let freeTotal = 0;
    for (let round = 0; round < 300; round += 1) {
      const radius = 4 + Math.floor(random() * 20);
      const candidates: GrabCandidate[] = Array.from({ length: Math.floor(random() * 60) }, (_, i) => ({
        id: `m${i}`,
        x: Math.round(random() * 1200),
        // Rangées communes et ordonnées libres mélangées.
        y: random() < 0.7 ? Math.floor(random() * 6) * 40 : random() * 240,
        ...(random() < 0.3 ? { halfHeight: random() * 45 } : {}),
      }));
      const expected = candidates
        .filter((a) => candidates.some((b) => a !== b && touches(a, b, radius)))
        .map(({ id }) => id).sort();
      expect(crowded(candidates, radius)).toEqual(expected);
      crowdedTotal += expected.length;
      freeTotal += candidates.length - expected.length;
    }
    expect(crowdedTotal).toBeGreaterThan(0);
    expect(freeTotal).toBeGreaterThan(0);
  });
});
