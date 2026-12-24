import {
  CHRONICLE_TYPES,
  CHRONICLE_TYPE_IDS,
  buildChronicleCreation,
  chronicleInterfaceMetaPatch,
  chronicleInterfaces,
  chronicleOffersInterface,
  hasOnlyAutomaticStart,
  isManualEntry,
  readChronicleFacts,
  resolveChronicleInterface,
  resolveChronicleType,
  resolveGraphEditingPolicy,
  type ChronicleTypeRegistry,
} from '../../chronicle-types';

const VIDEO = '/films/a.mp4';
const INVALID_METAS = [undefined, null, [], ['parcours'], 'parcours', 3];

describe('readChronicleFacts', () => {
  it('lit les trois faits', () => {
    expect(readChronicleFacts({ mode: 'chronometer', videoPath: VIDEO, meta: {} })).toEqual({
      timeBasis: 'chronometer', entry: 'live', video: true,
    });
    expect(readChronicleFacts({ mode: 'calendar', videoPath: null, meta: { entryMode: 'manual' } })).toEqual({
      timeBasis: 'calendar', entry: 'manual', video: false,
    });
  });

  it('un mode nul ou absent vaut dates, une observation absente aussi', () => {
    const calendar = { timeBasis: 'calendar', entry: 'live', video: false };
    for (const observation of [{ mode: null }, {}, null, undefined, { videoPath: '' }]) {
      expect(readChronicleFacts(observation)).toEqual(calendar);
    }
  });

  it('une vidéo ne compte qu’en durées, comme à l’écran', () => {
    for (const mode of ['calendar', null, undefined]) {
      expect(readChronicleFacts({ mode, videoPath: VIDEO }).video).toBe(false);
    }
    // Un Parcours garde son type malgré un fichier resté là.
    const { mode, meta } = buildChronicleCreation('parcours');
    expect(resolveChronicleType({ mode, meta, videoPath: VIDEO })).toBe('parcours');
  });

  it('hasOnlyAutomaticStart : un Début seul, en saisie manuelle', () => {
    const manual = { meta: { entryMode: 'manual' } };
    const start = { type: 'start' };
    expect(hasOnlyAutomaticStart(manual, [start])).toBe(true);
    expect(hasOnlyAutomaticStart({ meta: {} }, [start])).toBe(false);
    expect(hasOnlyAutomaticStart(null, [start])).toBe(false);
    for (const readings of [[], [{ type: 'data' }], [{}], [start, start], [start, { type: 'data' }]]) {
      expect(hasOnlyAutomaticStart(manual, readings)).toBe(false);
    }
  });

  it('isManualEntry ne reconnaît que la valeur exacte', () => {
    expect(isManualEntry({ meta: { entryMode: 'manual' } })).toBe(true);
    for (const observation of [null, undefined, {}, { meta: { entryMode: null } }, { meta: { entryMode: 'live' } },
      ...INVALID_METAS.map((meta) => ({ meta }))]) {
      expect(isManualEntry(observation)).toBe(false);
    }
  });
});

describe('resolveChronicleType', () => {
  it.each([
    ['calendar', 'live', null, 'direct'],
    [null, 'live', null, 'direct'],
    [undefined, 'live', null, 'direct'],
    ['chronometer', 'live', null, 'chronometer'],
    ['chronometer', 'live', VIDEO, 'video'],
    ['calendar', 'live', VIDEO, 'direct'],
    [null, 'live', VIDEO, 'direct'],
    ['calendar', 'manual', null, 'manual'],
    [null, 'manual', null, 'manual'],
    ['chronometer', 'manual', null, 'manual'],
    ['calendar', 'manual', VIDEO, 'manual'],
    ['chronometer', 'manual', VIDEO, 'manual'],
  ])('sans type déclaré : mode %s, saisie %s, vidéo %s → %s', (mode, entry, videoPath, expected) => {
    const meta = entry === 'manual' ? { entryMode: 'manual' } : null;
    expect(resolveChronicleType({ mode, videoPath, meta })).toBe(expected);
  });

  it('retient un type déclaré compatible', () => {
    for (const id of CHRONICLE_TYPE_IDS) {
      const videoPath = id === 'video' ? VIDEO : null;
      expect(resolveChronicleType({ ...buildChronicleCreation(id), videoPath })).toBe(id);
    }
    expect(resolveChronicleType({ mode: null, meta: { entryMode: 'manual', chronicleType: 'parcours' } })).toBe('parcours');
  });

  it.each([
    ['chronometer', 'chronometer', undefined, VIDEO, 'video'],
    ['direct', 'chronometer', undefined, null, 'chronometer'],
    ['direct', 'calendar', 'manual', null, 'manual'],
    ['video', 'chronometer', undefined, null, 'chronometer'],
    ['manual', 'calendar', undefined, null, 'direct'],
    ['parcours', 'chronometer', 'manual', null, 'manual'],
    ['parcours', 'chronometer', 'manual', VIDEO, 'manual'],
    ['video', 'calendar', undefined, VIDEO, 'direct'],
    ['parcours', 'calendar', undefined, null, 'direct'],
  ])('type %s déclaré, contredit par les faits (%s, %s, %s) → %s', (chronicleType, mode, entryMode, videoPath, expected) => {
    expect(resolveChronicleType({ mode, videoPath, meta: { chronicleType, entryMode } })).toBe(expected);
  });

  it('ignore une déclaration inconnue ou un meta invalide', () => {
    for (const chronicleType of ['autre', '', null, 1, {}, 'constructor']) {
      expect(resolveChronicleType({ mode: 'calendar', meta: { chronicleType } })).toBe('direct');
    }
    for (const meta of INVALID_METAS) {
      expect(resolveChronicleType({ mode: 'chronometer', meta })).toBe('chronometer');
      expect(resolveChronicleInterface({ mode: 'chronometer', meta })).toBe('full');
      expect(chronicleInterfaceMetaPatch({ meta }, 'atelier')).toBeNull();
    }
    expect(resolveChronicleType(null)).toBe('direct');
  });
});

describe('chroniques des versions 3.1.12 et 3.1.13', () => {
  const legacy = { entryMode: 'manual', interface: 'parcours' };

  it('saisie manuelle en dates avec l’ancienne préférence : Parcours, dans l’Atelier', () => {
    const observation = { mode: 'calendar', meta: legacy };
    expect(resolveChronicleType(observation)).toBe('parcours');
    expect(resolveChronicleInterface(observation)).toBe('atelier');
  });

  it.each([
    ['en direct', { mode: 'calendar', meta: { interface: 'parcours' } }, 'direct'],
    ['en durées', { mode: 'chronometer', meta: legacy }, 'manual'],
    ['en durées avec une vidéo', { mode: 'chronometer', videoPath: VIDEO, meta: legacy }, 'manual'],
    ['préférence retirée', { mode: 'calendar', meta: { entryMode: 'manual', interface: null } }, 'manual'],
  ])('%s : type déduit, interface complète', (_label, observation, expected) => {
    expect(resolveChronicleType(observation)).toBe(expected);
    expect(resolveChronicleInterface(observation)).toBe('full');
  });

  it('seule la valeur exacte vaut déclaration', () => {
    for (const value of ['', 'Parcours', 'atelier', 1, { name: 'parcours' }]) {
      expect(resolveChronicleType({ mode: 'calendar', meta: { entryMode: 'manual', interface: value } })).toBe('manual');
    }
  });

  it('un type déclaré l’emporte sur l’ancienne clé', () => {
    const observation = { mode: 'calendar', meta: { ...legacy, chronicleType: 'manual' } };
    expect(resolveChronicleType(observation)).toBe('manual');
    expect(resolveChronicleInterface(observation)).toBe('full');
  });

  it('passer à l’interface complète ne fait pas perdre le type', () => {
    const observation = { mode: 'calendar', meta: legacy };
    const patch = chronicleInterfaceMetaPatch(observation, 'full');
    expect(patch).toEqual({ interface: 'full', chronicleType: 'parcours' });
    const switched = { ...observation, meta: { ...legacy, ...patch } };
    expect(resolveChronicleType(switched)).toBe('parcours');
    expect(resolveChronicleInterface(switched)).toBe('full');
  });
});

describe('interfaces', () => {
  const parcours = (extra = {}) => {
    const { mode, meta } = buildChronicleCreation('parcours');
    return { mode, meta: { ...meta, ...extra } };
  };

  it('sans préférence valable, l’interface par défaut du type', () => {
    for (const extra of [{}, { interface: null }, { interface: 'autre' }, { interface: 1 }]) {
      expect(resolveChronicleInterface(parcours(extra))).toBe('atelier');
    }
    expect(resolveChronicleInterface({ mode: 'calendar' })).toBe('full');
  });

  it('la préférence n’est suivie que si le type la propose', () => {
    expect(resolveChronicleInterface(parcours({ interface: 'full' }))).toBe('full');
    expect(resolveChronicleInterface(parcours({ interface: 'atelier' }))).toBe('atelier');
    expect(resolveChronicleInterface({ mode: 'calendar', meta: { interface: 'atelier' } })).toBe('full');
  });

  it('dit quelles interfaces sont proposées', () => {
    expect(chronicleInterfaces(parcours())).toEqual(['atelier', 'full']);
    expect(chronicleOffersInterface(parcours(), 'atelier')).toBe(true);
    expect(chronicleOffersInterface({ mode: 'calendar' }, 'atelier')).toBe(false);
    expect(chronicleOffersInterface({ mode: 'calendar' }, 'full')).toBe(true);
  });

  it('bascule : la clé seule, dans les deux sens, et rien si rien ne change', () => {
    expect(chronicleInterfaceMetaPatch(parcours(), 'full')).toEqual({ interface: 'full' });
    expect(chronicleInterfaceMetaPatch(parcours({ interface: 'full' }), 'atelier')).toEqual({ interface: 'atelier' });
    expect(chronicleInterfaceMetaPatch(parcours(), 'atelier')).toBeNull();
    expect(chronicleInterfaceMetaPatch(parcours({ interface: 'full' }), 'full')).toBeNull();
    expect(chronicleInterfaceMetaPatch({ mode: 'calendar' }, 'atelier')).toBeNull();
    expect(chronicleInterfaceMetaPatch({ mode: 'calendar', meta: { interface: 'parcours' } }, 'full')).toBeNull();
  });

  it('ouvrir l’Atelier à un autre type : une ligne du registre suffit', () => {
    const registry: ChronicleTypeRegistry = {
      ...CHRONICLE_TYPES,
      direct: { ...CHRONICLE_TYPES.direct, interfaces: ['full', 'atelier'] },
    };
    const direct = { mode: 'calendar', meta: {} };
    expect(chronicleInterfaces(direct, registry)).toEqual(['full', 'atelier']);
    expect(chronicleOffersInterface(direct, 'atelier', registry)).toBe(true);
    expect(resolveChronicleInterface(direct, registry)).toBe('full');
    const patch = chronicleInterfaceMetaPatch(direct, 'atelier', registry);
    expect(patch).toEqual({ interface: 'atelier' });
    const switched = { ...direct, meta: { ...patch } };
    expect(resolveChronicleInterface(switched, registry)).toBe('atelier');
    expect(resolveChronicleType(switched, registry)).toBe('direct');
    expect(chronicleInterfaceMetaPatch(switched, 'full', registry)).toEqual({ interface: 'full' });
  });

  it('retirer l’Atelier à Parcours : aucune fonction ne s’appuie sur son identifiant', () => {
    const registry: ChronicleTypeRegistry = {
      ...CHRONICLE_TYPES,
      parcours: { ...CHRONICLE_TYPES.parcours, interfaces: ['full'] },
    };
    expect(resolveChronicleInterface(parcours({ interface: 'atelier' }), registry)).toBe('full');
    expect(chronicleOffersInterface(parcours(), 'atelier', registry)).toBe(false);
    expect(chronicleInterfaceMetaPatch(parcours(), 'atelier', registry)).toBeNull();
  });
});

describe('resolveGraphEditingPolicy', () => {
  const guarded = { consent: true, keepOriginal: true, tap: 'menu', defaultTool: 'view' };
  const free = { consent: false, keepOriginal: false, tap: 'editor', defaultTool: 'adjust' };

  it.each([
    ['direct', guarded], ['chronometer', guarded], ['video', guarded], ['manual', free], ['parcours', free],
  ] as const)('%s', (id, expected) => {
    const videoPath = id === 'video' ? VIDEO : null;
    expect(resolveGraphEditingPolicy({ ...buildChronicleCreation(id), videoPath })).toEqual(expected);
  });

  it('suit les faits, et protège une observation absente ou un meta invalide', () => {
    expect(resolveGraphEditingPolicy({ mode: 'calendar', meta: { chronicleType: 'parcours' } })).toEqual(guarded);
    expect(resolveGraphEditingPolicy(null)).toEqual(guarded);
    for (const meta of INVALID_METAS) expect(resolveGraphEditingPolicy({ meta })).toEqual(guarded);
  });

  it('changer la politique d’un type : une ligne du registre suffit', () => {
    const registry: ChronicleTypeRegistry = {
      ...CHRONICLE_TYPES,
      manual: { ...CHRONICLE_TYPES.manual, graphEditing: 'guarded' },
    };
    expect(resolveGraphEditingPolicy({ meta: { entryMode: 'manual' } }, registry)).toEqual(guarded);
  });
});
