import fs from 'fs';
import path from 'path';
import {
  ChronicV1Parser,
  normalizeChronicV1Data,
} from '../../import/chronic-v1';
import { EXCHANGE_CHRONOMETER_ZERO_MS } from '../../exchange/documents';

const FIXTURES_DIR = path.join(__dirname, 'fixtures');

function readFixture(name: string): Buffer {
  return fs.readFileSync(path.join(FIXTURES_DIR, name));
}

describe('ChronicV1Parser - import .chronic v1', () => {
  const parser = new ChronicV1Parser();

  describe('parse + normalize (sample-v3.chronic)', () => {
    // Fichier .chronic réel (version 3) : protocole à 4 catégories, 0 relevés.
    // Historiquement, ce fichier levait "Buffer size must be a multiple of
    // 16-bits" à cause du GraphManagerV1Parser désaligné.
    it('parse et normalise sans planter malgré un graphManager au format non reconnu', () => {
      const buffer = readFixture('sample-v3.chronic');

      const chronic = parser.parse(buffer);
      const normalized = normalizeChronicV1Data(chronic);

      expect(normalized.observation.name).toBe('Test');
      expect(normalized.observation.mode).toBe('calendar');
      expect(normalized.protocol).toBeDefined();
      expect(normalized.protocol?.categories?.length ?? 0).toBe(4);
      expect(normalized.readings).toHaveLength(0);

      const categories = normalized.protocol?.categories ?? [];
      expect(categories.find((category) => category.name === 'Evénement')?.action).toBe('discrete');
      expect(categories.find((category) => category.name === 'Lieu')?.graphPreferences?.displayMode).toBe(
        'background',
      );
    });

    it('expose un graphManager réinitialisé mais structurellement valide', () => {
      const chronic = parser.parse(readFixture('sample-v3.chronic'));

      expect(chronic.graphManager).toBeDefined();
      expect(Array.isArray(chronic.graphManager.layers)).toBe(true);
    });
  });

  describe('parse + normalize (sample-v3-with-readings.chronic)', () => {
    // Fichier .chronic réel (version 3) avec 1 catégorie et 93 relevés.
    it('importe le protocole et les relevés', () => {
      const buffer = readFixture('sample-v3-with-readings.chronic');

      const chronic = parser.parse(buffer);
      const normalized = normalizeChronicV1Data(chronic);

      expect(normalized.observation.name).toBe('decrochage gruau');
      expect(normalized.observation.mode).toBe('calendar');
      expect(normalized.protocol?.categories?.length ?? 0).toBe(1);
      expect(normalized.readings).toHaveLength(93);

      const firstReading = normalized.readings[0];
      expect(firstReading).toBeDefined();
      expect(firstReading.dateTime).toBeInstanceOf(Date);
    });
  });

  describe('robustesse', () => {
    it('lève une ParseError pour une version non supportée', () => {
      // Buffer avec un QDouble "version" = 42.0 (non supportée)
      const buf = Buffer.alloc(8);
      buf.writeDoubleBE(42.0, 0);

      expect(() => parser.parse(buf)).toThrow(/non supportée/);
    });
  });

  // Le format V1 note l'heure affichée par l'horloge, sans fuseau. Le serveur
  // web tourne en UTC : lire cette heure dans son propre fuseau la décalait.
  describe("heures d'une chronique V1", () => {
    it('lit un calendrier dans le fuseau demandé, quel que soit celui de la machine', () => {
      const normalized = normalizeChronicV1Data(
        parser.parse(readFixture('sample-v3-with-readings.chronic')),
        { timeZone: 'Europe/Paris' },
      );

      expect(normalized.readings[0].dateTime.toISOString()).toBe('2019-09-25T09:12:28.718Z');
      expect(normalized.readings[92].dateTime.toISOString()).toBe('2019-09-25T09:46:05.563Z');
      expect(normalized.observation.meta).toEqual({ timeZone: 'Europe/Paris' });
    });

    it("garde l'heure de la machine sans fuseau, ou avec un fuseau inconnu", () => {
      const chronic = parser.parse(readFixture('sample-v3-with-readings.chronic'));
      const expected = chronic.reading.readings[0].time;

      for (const options of [undefined, { timeZone: 'Mars/Olympus' }]) {
        const normalized = normalizeChronicV1Data(chronic, options);
        expect(normalized.readings[0].dateTime).toEqual(expected);
        expect(normalized.observation.meta).toBeUndefined();
      }
    });

    it('laisse passer une date illisible, refusée ensuite avec le nom du relevé', () => {
      const chronic = parser.parse(readFixture('sample-v3-with-readings.chronic'));
      chronic.reading.readings[0].time = new Date(NaN);

      const normalized = normalizeChronicV1Data(chronic, { timeZone: 'Europe/Paris' });
      expect(normalized.readings[0].dateTime.getTime()).toBeNaN();
      expect(normalized.readings).toHaveLength(93);
    });

    it('compte les durées du chronomètre depuis son zéro, sans fuseau', () => {
      const chronic = parser.parse(readFixture('sample-v3-with-readings.chronic'));
      const [first] = chronic.reading.readings;
      const normalized = normalizeChronicV1Data(
        {
          ...chronic,
          modeManager: { currentMode: 'chronometer' },
          reading: {
            ...chronic.reading,
            readings: [{ ...first, time: new Date(1989, 1, 9, 0, 1, 30, 250) }],
          },
        },
        { timeZone: 'Europe/Paris' },
      );

      expect(normalized.readings[0].dateTime.getTime() - EXCHANGE_CHRONOMETER_ZERO_MS).toBe(90_250);
      expect(normalized.observation.meta).toBeUndefined();
    });
  });
});
