import { DisplayModeEnum, ObservationModeEnum, ReadingTypeEnum } from '../../enums';
import { convertMobileObservation, convertMobileProtocolItems, mapDisplayMode } from '../../utils/mobile-compat';

const protocolItems = [
  {
    id: 1,
    name: 'Category',
    type: 'category',
    action: 'continuous',
    children: [
      {
        id: 2,
        name: 'Observable',
        type: 'observable',
      },
    ],
  },
];

describe('mobile-compat', () => {
  it('reconnaît tous les modes de tracé, trait vertical compris', () => {
    for (const mode of Object.values(DisplayModeEnum)) {
      expect(mapDisplayMode(mode)).toBe(mode);
    }
    expect(mapDisplayMode('inconnu')).toBeUndefined();
  });

  it('rend au graphe la visibilité, les étiquettes, le groupe ciblé et les descriptions', () => {
    const [category] = convertMobileProtocolItems([
      {
        id: 1,
        name: 'Contexte',
        description: 'Où et avec qui',
        type: 'category',
        meta: { graphExtras: { visible: false, supportGroupName: 'Travail', showLabel: 'oui' } },
        children: [
          { id: 2, name: 'Seul', type: 'observable', meta: { graphExtras: { showLabel: false } } },
        ],
      },
    ]);
    expect(category.description).toBe('Où et avec qui');
    // Une valeur invalide est ignorée.
    expect(category.graphPreferences).toEqual({ visible: false, supportGroupName: 'Travail' });
    expect(category.children?.[0].graphPreferences).toEqual({ showLabel: false });
  });

  it('treats mobile absolute readings as calendar even when legacy rows say chronometer', () => {
    const observation = convertMobileObservation(
      {
        id: 1,
        name: 'Mobile observation',
        mode: 'Chronometer',
      },
      protocolItems,
      [
        {
          id: 1,
          type: 'START',
          date: '2026-05-28T15:00:00.000',
        },
        {
          id: 2,
          type: 'DATA',
          name: 'Observable',
          date: '2026-05-28T15:00:10.000',
        },
      ]
    );

    expect(observation.mode).toBe(ObservationModeEnum.Calendar);
  });

  it('keeps chronometer mode for readings around the chronometer reference date', () => {
    const observation = convertMobileObservation(
      {
        id: 1,
        name: 'Legacy chronometer observation',
        mode: 'Chronometer',
      },
      protocolItems,
      [
        {
          id: 1,
          type: 'START',
          date: '1989-02-09T00:00:00.000Z',
        },
        {
          id: 2,
          type: 'DATA',
          name: 'Observable',
          date: '1989-02-09T00:00:10.000Z',
        },
      ]
    );

    expect(observation.mode).toBe(ObservationModeEnum.Chronometer);
    expect(observation.readings?.[0]?.type).toBe(ReadingTypeEnum.START);
  });

  it('preserves optional observation metadata through mobile conversion', () => {
    const meta = { timeZone: 'Europe/Paris', custom: { retained: true } };
    const converted = convertMobileObservation(
      { id: 1, name: 'Origin', mode: 'Calendar', meta },
      protocolItems,
      [{ id: 1, type: 'START', date: '2026-10-25T01:10:00.000Z' }],
    );
    expect(converted.meta).toEqual(meta);
    expect(convertMobileObservation(
      { id: 2, name: 'Legacy', mode: 'Calendar' }, protocolItems,
      [{ id: 1, type: 'START', date: '2026-10-25T01:10:00.000Z' }],
    ).meta).toBeUndefined();
  });

  it('mappe strokeWidth depuis meta SQLite mobile', () => {
    const converted = convertMobileProtocolItems([
      {
        id: 1,
        name: 'Catégorie',
        type: 'category',
        meta: { graphStrokeWidth: 6 },
        children: [
          {
            id: 2,
            name: 'Observable',
            type: 'observable',
            color: '#123456',
            meta: { graphStrokeWidth: 3 },
          },
        ],
      },
    ]);

    expect(converted[0].graphPreferences?.strokeWidth).toBe(6);
    expect(converted[0].children?.[0].graphPreferences).toEqual({
      color: '#123456',
      strokeWidth: 3,
    });
  });

  it('accepte un graphSupportCategoryId numérique depuis SQLite', () => {
    const converted = convertMobileProtocolItems([
      {
        id: 1,
        name: 'Catégorie',
        type: 'category',
        meta: { graphSupportCategoryId: 42 },
      },
    ]);

    expect(converted[0].graphPreferences?.supportCategoryId).toBe('42');
  });

  it('transmet meta des items (groupe, fin explicite, rôle de fin)', () => {
    const converted = convertMobileProtocolItems([
      {
        id: 1,
        name: 'Catégorie',
        type: 'category',
        meta: { group: 'Groupe A', explicitEnd: true },
        children: [
          { id: 2, name: 'Fin · Catégorie', type: 'observable', meta: { role: 'stateEnd' } },
          { id: 3, name: 'Observable', type: 'observable' },
        ],
      },
    ]);

    expect(converted[0].meta).toEqual({ group: 'Groupe A', explicitEnd: true });
    expect(converted[0].children?.[0].meta).toEqual({ role: 'stateEnd' });
    expect(converted[0].children?.[1].meta).toBeUndefined();
  });
});
