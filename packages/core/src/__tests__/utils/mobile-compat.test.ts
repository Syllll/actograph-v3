import { ObservationModeEnum, ReadingTypeEnum } from '../../enums';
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
  it('ne reconnaît pas le trait vertical, que le mobile ne dessine pas (repli Normal)', () => {
    expect(mapDisplayMode('verticalLine')).toBeUndefined();
    expect(mapDisplayMode('frieze')).toBe('frieze');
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
