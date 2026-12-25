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
import { getNewCategoryDefaults } from '../../utils/chronicle-templates';
import { normalizeNewCategoryDefaults } from '../../utils/observation-graph-meta';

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
const LIVE = 'entryToLiveHasReadings';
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
  manual: [LIVE, `${TIME} ${LIVE}`, `${TIME} ${LIVE}`, SAME, OK],
  parcours: [LIVE, `${TIME} ${LIVE}`, `${TIME} ${LIVE}`, OK, SAME],
};

// Une saisie manuelle ne s'enregistre pas en direct ; les deux dernières
// lignes vérifient seulement que chaque axe s'applique sans exception.
const RECORDING_TABLE: Table = {
  direct: [SAME, TIME, `${TIME} ${V_START}`, ENTRY, ENTRY],
  chronometer: [TIME, SAME, V_START, ENTRY, `${TIME} ${ENTRY}`],
  video: [`${TIME} ${TIME_VIDEO} ${V_OUT}`, V_OUT, SAME, ENTRY, `${TIME} ${TIME_VIDEO} ${ENTRY} ${V_OUT}`],
  manual: [`${LIVE} ${ENTRY}`, `${TIME} ${LIVE} ${ENTRY}`, `${TIME} ${LIVE} ${ENTRY} ${V_START}`, SAME, OK],
  parcours: [`${LIVE} ${ENTRY}`, `${TIME} ${LIVE} ${ENTRY}`, `${TIME} ${LIVE} ${ENTRY} ${V_START}`, OK, SAME],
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
          // Une vidéo jointe, ou des relevés passés en saisie manuelle, empêchent de revenir à l'identique.
          if (!there.reversible) {
            if (there.noReturnReason === 'readingsStayManual') expect(back.blockers).toContain(LIVE);
            else if (back.patch) expect(readChronicleFacts(apply(converted, back.patch)).video).toBe(true);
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

/**
 * `reversible` promet que le retour est possible dans le même état. Le Début
 * automatique ne compte pas dans `hasReadings` : le contexte est le même au
 * retour, qu'il ait été posé ou retiré entre-temps.
 */
describe('reversible est exact pour tous les couples', () => {
  const samples: [string, Sample][] = [
    ...CHRONICLE_TYPE_IDS.map((id): [string, Sample] => [id, sample(id)]),
    ['manual en durées', sample('manual', 'chronometer')],
    ['manual en durées avec vidéo', { ...sample('manual', 'chronometer'), videoPath: VIDEO }],
    ['direct, fichier vidéo sans effet', { ...sample('direct'), videoPath: VIDEO }],
    ['manual, fichier vidéo sans effet', { ...sample('manual'), videoPath: VIDEO }],
    ['parcours, fichier vidéo sans effet', { ...sample('parcours'), videoPath: VIDEO }],
  ];
  const cases = samples.flatMap(([label, observation]) => CHRONICLE_TYPE_IDS.flatMap((to) =>
    ([['vide', EMPTY], ['avec relevés', WITH_READINGS], ['démarrée', STARTED]] as const).flatMap(([state, base]) =>
      ([undefined, 'calendar', 'chronometer'] as const).map((timeBasis) =>
        [label, to, state, timeBasis, observation, base] as const))));

  it.each(cases)('%s → %s, %s, base %s', (_from, to, _state, timeBasis, observation, base) => {
    const { from, patch, reversible } = planChronicleConversion(observation, to, { ...base, timeBasis, videoPath: VIDEO });
    if (!patch) return;
    const converted = apply(observation, patch);
    expect(resolveChronicleType(converted)).toBe(to);
    const facts = readChronicleFacts(observation);
    const back = planChronicleConversion(converted, from, { ...base, timeBasis: facts.timeBasis, videoPath: VIDEO });
    const restored = back.patch ? readChronicleFacts(apply(converted, back.patch)) : null;
    if (reversible) expect(restored).toEqual(facts);
    else expect(restored).not.toEqual(facts);
  });
});

describe('Début automatique', () => {
  it.each<[ChronicleTypeId, ChronicleTypeId, boolean]>([
    ['direct', 'manual', false],
    ['direct', 'parcours', false],
    ['chronometer', 'manual', false],
    ['chronometer', 'parcours', true],
    ['manual', 'parcours', false],
    ['manual', 'direct', true],
    ['manual', 'chronometer', true],
    ['parcours', 'manual', false],
    ['parcours', 'direct', true],
    ['parcours', 'chronometer', true],
  ])('%s → %s : à supprimer %s', (from, to, expected) => {
    expect(planChronicleConversion(sample(from), to, EMPTY).dropsAutomaticStart).toBe(expected);
  });
});

describe('fichier vidéo resté sur une chronique en dates', () => {
  const orphan = { mode: 'calendar', videoPath: VIDEO, meta: {} };

  it('se convertit comme une observation en direct, sans toucher au fichier', () => {
    for (const to of ['manual', 'parcours'] as const) {
      const plan = planChronicleConversion(orphan, to, WITH_READINGS);
      // Le fichier sans effet ne compte pas : seuls les relevés empêchent le retour.
      expect(plan).toMatchObject({ from: 'direct', allowed: true, noReturnReason: 'readingsStayManual' });
      expect(plan.patch).not.toHaveProperty('videoPath');
      expect(plan.effects).not.toContain('videoHidden');
    }
  });

  it('en durées, le fichier reprend effet : type Vidéo sans le redemander, Chronomètre refusé', () => {
    const video = planChronicleConversion(orphan, 'video', EMPTY);
    expect(video).toMatchObject({ allowed: true, needsVideoFile: false, reversible: false });
    expect(video.patch).toMatchObject({ mode: 'chronometer' });
    expect(video.patch).not.toHaveProperty('videoPath');
    expect(resolveChronicleType(apply(orphan, video.patch as ChronicleConversionPatch))).toBe('video');
    expect(planChronicleConversion(orphan, 'video', { ...EMPTY, videoPath: '/autre.mp4' }).patch)
      .toHaveProperty('videoPath', '/autre.mp4');
    expect(planChronicleConversion(orphan, 'chronometer', EMPTY).blockers).toEqual(['videoCannotBeRemoved']);
  });
});

describe('PATCH et effets', () => {
  it('vidéo → saisie manuelle : le lecteur disparaît, le fichier reste', () => {
    const plan = planChronicleConversion(sample('video'), 'manual', WITH_READINGS);
    expect(plan.effects).toEqual(['entryToManual', 'videoHidden']);
    expect(plan.patch).not.toHaveProperty('videoPath');
  });

  it('l’écran annoncé suit l’interface réellement ouverte', () => {
    const effects = (from: Sample, to: ChronicleTypeId) => planChronicleConversion(from, to, WITH_READINGS).effects;
    const inFull = { ...sample('parcours'), meta: { ...sample('parcours').meta, interface: 'full' } };
    expect(effects(sample('parcours'), 'manual')).toEqual(['interfaceToFull']);
    // Un `full` laissé par la 3.3.0 ne change rien à l'annonce.
    expect(effects(inFull, 'manual')).toEqual(['interfaceToFull']);
    expect(effects(sample('manual'), 'parcours')).toEqual(['interfaceToAtelier', 'categoryDefaultsSet']);
  });

  it('newCategoryDefaults : retiré quand la saisie devient directe, gardé sinon', () => {
    const parcours = sample('parcours');
    const toDirect = planChronicleConversion(parcours, 'direct', EMPTY).patch as ChronicleConversionPatch;
    expect(toDirect.meta).toEqual({
      chronicleType: 'direct', interface: null, entryMode: null, newCategoryDefaults: null,
    });
    const direct = apply(parcours, toDirect);
    expect(normalizeNewCategoryDefaults(direct.meta)).toEqual({ explicitEnd: false, displayMode: null });
    expect(getNewCategoryDefaults(direct.meta, {})).toEqual({});
    expect(direct.meta).toMatchObject({ timeDisplayFormat: 'dateOnly', readingsView: 'ranges' });
    // Reposé au retour ; intact entre deux saisies manuelles.
    expect(planChronicleConversion(direct, 'parcours', WITH_READINGS).patch?.meta).toHaveProperty(
      'newCategoryDefaults', { explicitEnd: true, displayMode: 'frieze' });
    expect(planChronicleConversion(parcours, 'manual', WITH_READINGS).patch?.meta)
      .not.toHaveProperty('newCategoryDefaults');
  });

  it('direct → manual', () => {
    const plan = planChronicleConversion({ mode: 'calendar', meta: null }, 'manual', WITH_READINGS);
    expect(plan.effects).toEqual(['entryToManual']);
    expect(plan).toMatchObject({ reversible: false, noReturnReason: 'readingsStayManual' });
    expect(planChronicleConversion({ mode: 'calendar', meta: null }, 'manual', EMPTY))
      .toMatchObject({ reversible: true, noReturnReason: null });
    expect(plan.patch).toEqual({
      meta: { chronicleType: 'manual', interface: null, entryMode: 'manual', endRequired: true },
    });
  });

  it('direct → parcours pose les réglages des nouvelles lignes', () => {
    const plan = planChronicleConversion({ mode: null }, 'parcours', WITH_READINGS);
    expect(plan.effects).toEqual(['interfaceToAtelier', 'entryToManual', 'categoryDefaultsSet']);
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
    expect(plan.effects).toEqual([
      'interfaceToFull', 'timeBasisToChronometer', 'entryToLive', 'durationsShownInDays', 'categoryDefaultsRemoved',
    ]);
    expect(plan.patch).toEqual({
      mode: 'chronometer',
      meta: { chronicleType: 'chronometer', interface: null, entryMode: null, newCategoryDefaults: null },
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
    expect(planChronicleConversion(sample('manual', 'chronometer'), 'video', context).blockers).toEqual([LIVE]);
    expect(planChronicleConversion(sample('direct'), 'video', context).blockers).toEqual(['timeBasisHasReadings']);
  });

  it('une vidéo déjà jointe suit la chronique, même avec des relevés', () => {
    const toManual = planChronicleConversion(sample('video'), 'manual', { ...WITH_READINGS, videoPath: '/autre.mp4' });
    expect(toManual.patch).not.toHaveProperty('videoPath');
    expect(toManual).toMatchObject({ reversible: false, noReturnReason: 'readingsStayManual' });
    const manual = apply(sample('video'), toManual.patch as ChronicleConversionPatch);
    expect(planChronicleConversion(manual, 'video', WITH_READINGS).blockers).toEqual([LIVE]);
    // Vide, elle revient au type Vidéo avec son fichier.
    expect(planChronicleConversion(manual, 'video', EMPTY)).toMatchObject({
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

describe('conséquences annoncées', () => {
  const effects = (from: Sample, to: ChronicleTypeId, context: ChronicleConversionContext) =>
    planChronicleConversion(from, to, context).effects;
  const AUTOMATIC: ChronicleConversionContext = { ...EMPTY, hasAutomaticStart: true, missingEnd: true };
  const UNFINISHED: ChronicleConversionContext = { ...WITH_READINGS, missingEnd: true };
  const inDurations = sample('manual', 'chronometer');

  it.each<[string, Sample, ChronicleTypeId, string[]]>([
    ['parcours → direct', sample('parcours'), 'direct', [LIVE]],
    ['manual → direct', sample('manual'), 'direct', [LIVE]],
    ['manual en durées → chronometer', inDurations, 'chronometer', [LIVE]],
    ['manual en durées → video', inDurations, 'video', [LIVE]],
  ])('saisie à la main → en direct, %s : seulement sur une chronique vide', (_label, from, to, blockers) => {
    const context = { ...UNFINISHED, videoPath: VIDEO };
    expect(planChronicleConversion(from, to, context))
      .toMatchObject({ allowed: false, blockers, patch: null, needsVideoFile: false });
    // Vide, avec ou sans Début automatique.
    for (const empty of [EMPTY, AUTOMATIC]) {
      expect(planChronicleConversion(from, to, { ...empty, videoPath: VIDEO }))
        .toMatchObject({ allowed: true, blockers: [] });
    }
  });

  it('en direct ou Parcours ↔ saisie manuelle : permis avec des relevés', () => {
    for (const [from, to] of [['direct', 'manual'], ['direct', 'parcours'], ['chronometer', 'manual'],
      ['video', 'manual'], ['parcours', 'manual'], ['manual', 'parcours']] as const) {
      expect(planChronicleConversion(sample(from), to, WITH_READINGS).allowed).toBe(true);
    }
  });

  it('vers une saisie manuelle : la Fin manquante bloque les statistiques, si elle est exigée', () => {
    expect(effects(sample('direct'), 'manual', UNFINISHED)).toEqual(['entryToManual', 'endReadingRequired']);
    expect(effects(sample('direct'), 'manual', WITH_READINGS)).toEqual(['entryToManual']);
    expect(effects({ mode: 'calendar', meta: { endRequired: false } }, 'manual', UNFINISHED)).toEqual(['entryToManual']);
    // Elle manquait déjà : rien ne change entre deux saisies manuelles.
    expect(effects(sample('parcours'), 'manual', UNFINISHED)).toEqual(['interfaceToFull']);
  });

  it('dates seules : heures masquées en direct, jours seulement en durées', () => {
    expect(effects(sample('parcours'), 'direct', EMPTY)).toContain('hoursStayHidden');
    expect(effects(sample('parcours'), 'manual', EMPTY)).not.toContain('hoursStayHidden');
    const toChronometer = effects(sample('parcours'), 'chronometer', EMPTY);
    expect(toChronometer).toContain('durationsShownInDays');
    expect(toChronometer).not.toContain('hoursStayHidden');
  });

  it('newCategoryDefaults : annoncé seulement s’il est posé ou retiré', () => {
    expect(effects(sample('parcours'), 'direct', EMPTY)).toContain('categoryDefaultsRemoved');
    expect(effects(sample('manual'), 'parcours', EMPTY)).toContain('categoryDefaultsSet');
    const kept = { ...sample('manual'), meta: { ...sample('parcours').meta, chronicleType: 'manual' } };
    expect(effects(kept, 'parcours', EMPTY)).not.toContain('categoryDefaultsSet');
  });

  it.each<[string, Sample, ChronicleTypeId, ChronicleConversionContext, string | null]>([
    ['manual → direct', sample('manual'), 'direct', AUTOMATIC, 'automaticStartRemoved'],
    ['parcours → video', sample('parcours'), 'video', AUTOMATIC, 'automaticStartRemoved'],
    ['manual en durées → parcours', inDurations, 'parcours', AUTOMATIC, 'automaticStartReplaced'],
    ['manual → parcours', sample('manual'), 'parcours', AUTOMATIC, null],
    ['chronometer → parcours', sample('chronometer'), 'parcours', EMPTY, 'automaticStartAdded'],
    ['direct → manual, avec relevés', sample('direct'), 'manual', WITH_READINGS, null],
  ])('Début automatique, %s : %#', (_label, from, to, context, expected) => {
    expect(effects(from, to, context).filter((effect) => effect.startsWith('automaticStart')))
      .toEqual(expected ? [expected] : []);
  });

  it('annotations : déplacées seulement si la base de temps change', () => {
    const annotations = { v: 1, visible: true, items: [{ id: 'a', kind: 'note', at: 1000, text: 'Note' }] };
    const noted = { ...sample('chronometer'), meta: { ...sample('chronometer').meta, annotations } };
    expect(effects(noted, 'direct', EMPTY)).toContain('annotationsMoved');
    expect(effects(noted, 'manual', EMPTY)).not.toContain('annotationsMoved');
    expect(effects(sample('chronometer'), 'direct', EMPTY)).not.toContain('annotationsMoved');
  });
});
