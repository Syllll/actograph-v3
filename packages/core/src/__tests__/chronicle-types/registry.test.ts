import * as core from '../../index';
import {
  CHRONICLE_INTERFACE_IDS,
  CHRONICLE_TYPES,
  CHRONICLE_TYPE_IDS,
  getChronicleTypeDefinition,
  isChronicleTypeId,
} from '../../chronicle-types';

describe('registre des types de chronique', () => {
  it('décrit chaque type sous son propre identifiant', () => {
    expect(Object.keys(CHRONICLE_TYPES)).toEqual([...CHRONICLE_TYPE_IDS]);
    for (const id of CHRONICLE_TYPE_IDS) expect(getChronicleTypeDefinition(id).id).toBe(id);
  });

  it.each([
    ['direct', 'calendar', 'live', 'forbidden', ['full']],
    ['chronometer', 'chronometer', 'live', 'forbidden', ['full']],
    ['video', 'chronometer', 'live', 'required', ['full']],
    ['manual', 'any', 'manual', 'any', ['full']],
    ['parcours', 'calendar', 'manual', 'forbidden', ['atelier', 'full']],
  ] as const)('%s', (id, timeBasis, entry, video, interfaces) => {
    expect(CHRONICLE_TYPES[id]).toMatchObject({ timeBasis, entry, video, interfaces });
  });

  it('seul Parcours doit être déclaré, et chaque base de départ respecte le type', () => {
    expect(CHRONICLE_TYPE_IDS.filter((id) => CHRONICLE_TYPES[id].mustBeDeclared)).toEqual(['parcours']);
    for (const { timeBasis, creation } of Object.values(CHRONICLE_TYPES)) {
      expect(['any', creation.timeBasis]).toContain(timeBasis);
    }
  });

  it('propose des interfaces connues, sans doublon', () => {
    for (const { interfaces } of Object.values(CHRONICLE_TYPES)) {
      expect(new Set(interfaces).size).toBe(interfaces.length);
      for (const id of interfaces) expect(CHRONICLE_INTERFACE_IDS).toContain(id);
    }
  });

  it('protège les chroniques enregistrées, laisse libres celles écrites à la main', () => {
    expect(CHRONICLE_TYPE_IDS.map((id) => [id, CHRONICLE_TYPES[id].graphEditing])).toEqual([
      ['direct', 'guarded'], ['chronometer', 'guarded'], ['video', 'guarded'], ['manual', 'free'], ['parcours', 'free'],
    ]);
  });

  it('reconnaît un identifiant de type', () => {
    expect(isChronicleTypeId('video')).toBe(true);
    for (const value of ['Video', '', 'constructor', null, 1, {}]) {
      expect(isChronicleTypeId(value)).toBe(false);
    }
  });

  it('est exporté par le paquet, clé d’interface comprise', () => {
    expect(core.CHRONICLE_TYPES).toBe(CHRONICLE_TYPES);
    expect(core.CHRONICLE_TYPE_META_KEY).toBe('chronicleType');
    expect(core.CHRONICLE_INTERFACE_META_KEY).toBe('interface');
    expect(typeof core.planChronicleConversion).toBe('function');
  });
});
