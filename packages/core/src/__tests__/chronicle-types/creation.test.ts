import { CHRONICLE_TYPE_IDS, buildChronicleCreation } from '../../chronicle-types';

describe('buildChronicleCreation', () => {
  it.each([
    ['direct', 'calendar'],
    ['chronometer', 'chronometer'],
    ['video', 'chronometer'],
  ] as const)('%s : mode %s et type déclaré seulement', (id, mode) => {
    expect(buildChronicleCreation(id)).toEqual({ mode, meta: { chronicleType: id } });
  });

  it('manual : dates par défaut, durées au choix', () => {
    const meta = { chronicleType: 'manual', entryMode: 'manual', endRequired: true };
    expect(buildChronicleCreation('manual')).toEqual({ mode: 'calendar', meta });
    expect(buildChronicleCreation('manual', { timeBasis: 'chronometer' })).toEqual({ mode: 'chronometer', meta });
  });

  it('parcours : options générales du récit sur plusieurs années', () => {
    expect(buildChronicleCreation('parcours')).toEqual({
      mode: 'calendar',
      meta: {
        chronicleType: 'parcours',
        entryMode: 'manual',
        endRequired: true,
        timeDisplayFormat: 'dateOnly',
        graphFriezeLabels: 'auto',
        graphFriezeHeight: 26,
        readingsView: 'ranges',
        newCategoryDefaults: { explicitEnd: true, displayMode: 'frieze' },
      },
    });
  });

  it('n’écrit jamais l’interface, et ignore une base de temps que le type impose', () => {
    for (const id of CHRONICLE_TYPE_IDS) {
      expect(buildChronicleCreation(id).meta).not.toHaveProperty('interface');
    }
    expect(buildChronicleCreation('parcours', { timeBasis: 'chronometer' }).mode).toBe('calendar');
    expect(buildChronicleCreation('video', { timeBasis: 'calendar' }).mode).toBe('chronometer');
  });

  it('rend un objet neuf à chaque appel', () => {
    const first = buildChronicleCreation('parcours').meta;
    (first.newCategoryDefaults as Record<string, unknown>).explicitEnd = false;
    expect(buildChronicleCreation('parcours').meta.newCategoryDefaults).toEqual({
      explicitEnd: true, displayMode: 'frieze',
    });
  });
});
