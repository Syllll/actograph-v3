import {
  CHRONICLE_TYPE_IDS,
  buildChronicleCreation,
  planChronicleConversion,
  readChronicleFacts,
  resolveChronicleInterface,
  resolveChronicleType,
  type ChronicleConversionContext,
  type ChronicleConversionPatch,
  type ChronicleTypeId,
} from '../../chronicle-types';

const VIDEO = '/films/a.mp4';

const EMPTY: ChronicleConversionContext = { hasReadings: false, recording: false, recordingStarted: false };
const WITH_READINGS: ChronicleConversionContext = { ...EMPTY, hasReadings: true };
const RECORDING: ChronicleConversionContext = { hasReadings: true, recording: true, recordingStarted: true };
/** Du temps s'est écoulé, sans relevé. */
const STARTED: ChronicleConversionContext = { ...EMPTY, recordingStarted: true };

interface Sample {
  mode?: string | null;
  videoPath?: string | null;
  meta?: Record<string, unknown> | null;
}

const sample = (id: ChronicleTypeId, timeBasis?: 'calendar' | 'chronometer'): Sample => ({
  ...buildChronicleCreation(id, { timeBasis }),
  videoPath: id === 'video' ? VIDEO : null,
});

/** Fusion de l'API : clé par clé, `null` reste écrit. */
const apply = (observation: Sample, patch: ChronicleConversionPatch): Sample => ({
  ...observation,
  ...patch,
  meta: { ...(observation.meta ?? {}), ...patch.meta },
});

const OK = 'ok';
const FILE = 'fichier';
const SAME = 'sameType';
const TIME = 'timeBasisHasReadings';
const TIME_VIDEO = 'timeBasisHasVideo';
const ENTRY = 'entryWhileRecording';
const V_START = 'videoRecordingStarted';
const V_OUT = 'videoCannotBeRemoved';

/** Lignes : type de départ (`manual` en dates) ; colonnes : cibles, dans l'ordre du registre. */
type Table = Record<ChronicleTypeId, string[]>;

const EMPTY_TABLE: Table = {
  direct: [SAME, OK, FILE, OK, OK],
  chronometer: [OK, SAME, FILE, OK, OK],
  video: [`${TIME_VIDEO} ${V_OUT}`, V_OUT, SAME, OK, `${TIME_VIDEO} ${V_OUT}`],
  manual: [OK, OK, FILE, SAME, OK],
  parcours: [OK, OK, FILE, OK, SAME],
};

const READINGS_TABLE: Table = {
  direct: [SAME, TIME, TIME, OK, OK],
  chronometer: [TIME, SAME, FILE, OK, TIME],
  video: [`${TIME} ${TIME_VIDEO} ${V_OUT}`, V_OUT, SAME, OK, `${TIME} ${TIME_VIDEO} ${V_OUT}`],
  manual: [OK, TIME, TIME, SAME, OK],
  parcours: [OK, TIME, TIME, OK, SAME],
};

// Une saisie manuelle ne s'enregistre pas en direct ; les deux dernières
// lignes vérifient seulement que chaque axe s'applique sans exception.
const RECORDING_TABLE: Table = {
  direct: [SAME, TIME, `${TIME} ${V_START}`, ENTRY, ENTRY],
  chronometer: [TIME, SAME, V_START, ENTRY, `${TIME} ${ENTRY}`],
  video: [`${TIME} ${TIME_VIDEO} ${V_OUT}`, V_OUT, SAME, ENTRY, `${TIME} ${TIME_VIDEO} ${ENTRY} ${V_OUT}`],
  manual: [ENTRY, `${TIME} ${ENTRY}`, `${TIME} ${ENTRY} ${V_START}`, SAME, OK],
  parcours: [ENTRY, `${TIME} ${ENTRY}`, `${TIME} ${ENTRY} ${V_START}`, OK, SAME],
};

const STARTED_TABLE: Table = {
  ...EMPTY_TABLE,
  direct: [SAME, OK, V_START, OK, OK],
  chronometer: [OK, SAME, V_START, OK, OK],
  manual: [OK, OK, V_START, SAME, OK],
  parcours: [OK, OK, V_START, OK, SAME],
};

const pairs = (table: Table) =>
  CHRONICLE_TYPE_IDS.flatMap((from) => CHRONICLE_TYPE_IDS.map((to, i) => [from, to, table[from][i]] as const));

describe.each([
  ['chronique vide', EMPTY, EMPTY_TABLE],
  ['avec des relevés', WITH_READINGS, READINGS_TABLE],
  ['enregistrement en cours', RECORDING, RECORDING_TABLE],
  ['session démarrée sans relevé', STARTED, STARTED_TABLE],
])('les 25 couples : %s', (_label, context, table) => {
  it.each(pairs(table))('%s → %s : %s', (from, to, expected) => {
    const plan = planChronicleConversion(sample(from), to, context);
    const possible = expected === OK || expected === FILE;
    expect(plan).toMatchObject({
      from,
      to,
      allowed: possible,
      blockers: possible ? [] : expected.split(' '),
      needsVideoFile: expected === FILE,
    });
    expect(plan.patch !== null).toBe(expected === OK);
  });
});

describe('résultat d’une conversion', () => {
  const context = { ...EMPTY, videoPath: VIDEO };

  it('le PATCH donne le type visé, dans son interface par défaut', () => {
    for (const from of CHRONICLE_TYPE_IDS) {
      for (const to of CHRONICLE_TYPE_IDS) {
        const observation = sample(from);
        observation.meta = { ...observation.meta, interface: from === 'parcours' ? 'full' : 'parcours' };
        // L'ancienne valeur est sans effet : le type est déclaré.
        expect(resolveChronicleType(observation)).toBe(from);
        const { patch } = planChronicleConversion(observation, to, context);
        if (!patch) continue;
        const converted = apply(observation, patch);
        expect(resolveChronicleType(converted)).toBe(to);
        expect(converted.meta?.interface).toBeNull();
        expect(resolveChronicleInterface(converted)).toBe(to === 'parcours' ? 'atelier' : 'full');
      }
    }
  });

  it('un aller-retour rend les mêmes faits et le même type', () => {
    let count = 0;
    const samples = [...CHRONICLE_TYPE_IDS.map((id) => sample(id)), sample('manual', 'chronometer')];
    for (const observation of samples) {
      const from = resolveChronicleType(observation);
      const facts = readChronicleFacts(observation);
      for (const to of CHRONICLE_TYPE_IDS) {
        for (const base of [context, WITH_READINGS]) {
          const there = planChronicleConversion(observation, to, base);
          if (!there.patch) continue;
          const converted = apply(observation, there.patch);
          const back = planChronicleConversion(converted, from, { ...base, timeBasis: facts.timeBasis });
          // Seule une vidéo jointe empêche de revenir à l'identique.
          if (!there.reversible) {
            if (back.patch) expect(readChronicleFacts(apply(converted, back.patch)).video).toBe(true);
            continue;
          }
          expect(back.patch).not.toBeNull();
          const restored = apply(converted, back.patch as ChronicleConversionPatch);
          expect(readChronicleFacts(restored)).toEqual(facts);
          expect(resolveChronicleType(restored)).toBe(from);
          count += 1;
        }
      }
    }
    expect(count).toBeGreaterThan(15);
  });
});

describe('PATCH et effets', () => {
  it('direct → manual', () => {
    const plan = planChronicleConversion({ mode: 'calendar', meta: null }, 'manual', WITH_READINGS);
    expect(plan.effects).toEqual(['entryToManual']);
    expect(plan.reversible).toBe(true);
    expect(plan.patch).toEqual({
      meta: { chronicleType: 'manual', interface: null, entryMode: 'manual', endRequired: true },
    });
  });

  it('direct → parcours pose les réglages des nouvelles lignes', () => {
    const plan = planChronicleConversion({ mode: null }, 'parcours', WITH_READINGS);
    expect(plan.effects).toEqual(['interfaceToAtelier', 'entryToManual']);
    expect(plan.patch).toEqual({
      meta: {
        chronicleType: 'parcours',
        interface: null,
        entryMode: 'manual',
        endRequired: true,
        newCategoryDefaults: { explicitEnd: true, displayMode: 'frieze' },
      },
    });
  });

  it('parcours → chronometer change la base de temps et la saisie', () => {
    const plan = planChronicleConversion(sample('parcours'), 'chronometer', EMPTY);
    expect(plan.effects).toEqual(['interfaceToFull', 'timeBasisToChronometer', 'entryToLive']);
    expect(plan.patch).toEqual({
      mode: 'chronometer',
      meta: { chronicleType: 'chronometer', interface: null, entryMode: null },
    });
  });

  it('une valeur existante n’est jamais remplacée, une clé retirée est reposée', () => {
    const meta = {
      endRequired: false,
      newCategoryDefaults: { explicitEnd: false },
      timeDisplayFormat: 'dateTime',
      graphFriezeHeight: 40,
    };
    const observation = { mode: 'calendar', meta };
    const { patch } = planChronicleConversion(observation, 'parcours', EMPTY);
    expect(patch?.meta).toEqual({ chronicleType: 'parcours', interface: null, entryMode: 'manual' });
    expect(observation.meta).toBe(meta);
    expect(
      planChronicleConversion({ mode: 'calendar', meta: { endRequired: null } }, 'manual', EMPTY).patch?.meta,
    ).toHaveProperty('endRequired', true);
  });

  it('une ancienne saisie manuelle sans endRequired garde ses statistiques', () => {
    const { patch } = planChronicleConversion(
      { mode: 'calendar', meta: { entryMode: 'manual' } }, 'parcours', WITH_READINGS);
    expect(patch?.meta).not.toHaveProperty('endRequired');
  });

  it('joindre une vidéo : fichier attendu, puis PATCH irréversible', () => {
    for (const videoPath of [undefined, null, '', '  ']) {
      expect(planChronicleConversion(sample('chronometer'), 'video', { ...EMPTY, videoPath }))
        .toMatchObject({ allowed: true, needsVideoFile: true, patch: null, reversible: false });
    }
    const plan = planChronicleConversion(sample('direct'), 'video', { ...EMPTY, videoPath: VIDEO });
    expect(plan).toMatchObject({ allowed: true, needsVideoFile: false, reversible: false });
    expect(plan.effects).toEqual(['timeBasisToChronometer', 'videoAttached']);
    expect(plan.patch).toEqual({
      mode: 'chronometer',
      videoPath: VIDEO,
      meta: { chronicleType: 'video', interface: null, entryMode: null },
    });
  });

  it('des relevés n’empêchent pas de joindre une vidéo si la base de temps ne change pas', () => {
    const context = { ...WITH_READINGS, videoPath: VIDEO };
    expect(planChronicleConversion(sample('chronometer'), 'video', context).patch).toEqual({
      videoPath: VIDEO,
      meta: { chronicleType: 'video', interface: null, entryMode: null },
    });
    expect(planChronicleConversion(sample('manual', 'chronometer'), 'video', context).allowed).toBe(true);
    expect(planChronicleConversion(sample('direct'), 'video', context).blockers).toEqual(['timeBasisHasReadings']);
  });

  it('une vidéo déjà jointe suit la chronique, même avec des relevés', () => {
    const toManual = planChronicleConversion(sample('video'), 'manual', { ...WITH_READINGS, videoPath: '/autre.mp4' });
    expect(toManual.patch).not.toHaveProperty('videoPath');
    expect(toManual.reversible).toBe(true);
    const manual = apply(sample('video'), toManual.patch as ChronicleConversionPatch);
    expect(planChronicleConversion(manual, 'video', WITH_READINGS)).toMatchObject({
      allowed: true, needsVideoFile: false, effects: ['entryToLive'],
    });
  });

  it('manual : base de temps au choix, selon la règle commune', () => {
    const chosen = { ...EMPTY, timeBasis: 'chronometer' as const };
    expect(planChronicleConversion(sample('direct'), 'manual', chosen).patch?.mode).toBe('chronometer');
    expect(planChronicleConversion(sample('chronometer'), 'manual', EMPTY).patch).not.toHaveProperty('mode');
    expect(planChronicleConversion(sample('direct'), 'manual', { ...chosen, hasReadings: true }).blockers)
      .toEqual(['timeBasisHasReadings']);
    expect(planChronicleConversion(sample('video'), 'manual', { ...EMPTY, timeBasis: 'calendar' }).blockers)
      .toEqual(['timeBasisHasVideo']);
    // Un type qui impose sa base de temps ignore ce choix.
    expect(planChronicleConversion(sample('manual'), 'parcours', chosen).patch).not.toHaveProperty('mode');
  });

  it('chronique 3.1.13 : la conversion retire l’ancienne clé', () => {
    const legacy = { mode: 'calendar', meta: { entryMode: 'manual', interface: 'parcours' } };
    const plan = planChronicleConversion(legacy, 'manual', WITH_READINGS);
    expect(plan.from).toBe('parcours');
    expect(plan.effects).toEqual(['interfaceToFull']);
    expect(resolveChronicleType(apply(legacy, plan.patch as ChronicleConversionPatch))).toBe('manual');
  });

  it('un meta invalide est lu comme vide', () => {
    for (const meta of [null, [], 'manual', 2]) {
      const plan = planChronicleConversion({ mode: 'calendar', meta }, 'manual', EMPTY);
      expect(plan.from).toBe('direct');
      expect(plan.patch?.meta).toEqual({
        chronicleType: 'manual', interface: null, entryMode: 'manual', endRequired: true,
      });
    }
  });
});
