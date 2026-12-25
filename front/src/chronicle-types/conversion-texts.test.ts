import {
  buildChronicleCreation,
  planChronicleConversion,
  type ChronicleConversionContext,
  type ChronicleTypeId,
} from '@actograph/core';
import fr from 'src/i18n/fr';
import enUS from 'src/i18n/en-US';
import { conversionMessage } from './conversion-texts';

const EMPTY: ChronicleConversionContext = { hasReadings: false, recording: false, recordingStarted: false };
/** Une saisie manuelle vide a toujours son Début automatique. */
const AUTOMATIC = { ...EMPTY, hasAutomaticStart: true, missingEnd: true };
const FINISHED = { ...EMPTY, hasReadings: true };
const UNFINISHED = { ...FINISHED, missingEnd: true };

const text = (messages: unknown, key: string, params: Record<string, string> = {}): string => {
  const found = key.split('.').reduce<unknown>(
    (node, part) => (node as Record<string, unknown> | undefined)?.[part], messages);
  if (typeof found !== 'string') throw new Error(`Texte absent : ${key}`);
  return found.replace(/\{(\w+)\}/g, (_match, name: string) => params[name]);
};

/** Le message tel qu'il est lu : phrase d'ouverture, données, changements, retour. */
const message = (
  from: ChronicleTypeId, to: ChronicleTypeId, context: ChronicleConversionContext, messages: unknown = fr,
) => {
  const plan = planChronicleConversion(
    { ...buildChronicleCreation(from), videoPath: null }, to, context);
  expect(plan.allowed).toBe(true);
  const { introKey, fromKey, toKey, dataKeys, effectKeys, reversibleKey } = conversionMessage(plan);
  return {
    intro: text(messages, introKey, { from: text(messages, fromKey), to: text(messages, toKey) }),
    data: dataKeys.map((key) => text(messages, key)).join(' '),
    changes: effectKeys.map((key) => text(messages, key)),
    back: text(messages, reversibleKey),
  };
};

const UNCHANGED = 'Vos données ne changent pas : protocole, relevés et réglages du graphe sont conservés.';
const KEPT = 'Votre protocole et les réglages du graphe sont conservés.';

describe('message de confirmation', () => {
  it('Parcours vide → en direct : le Début automatique est retiré', () => {
    const { intro, data, changes, back } = message('parcours', 'direct', AUTOMATIC);
    expect(intro).toBe('Votre chronique est un Parcours. Vous allez la passer en observation en direct.');
    expect(data).toBe(`${KEPT} Le relevé Début, posé automatiquement, est retiré : un nouveau sera posé au démarrage de l'observation.`);
    expect(changes).toHaveLength(4);
    expect(changes.join(' ')).toContain('Les heures restent masquées.');
    expect(changes.join(' ')).not.toContain('« Démarrer »');
    expect(back).toMatch(/^Réversible/);
  });

  it('Parcours avec relevés → en direct : rien ne change, et ce que fera « Démarrer »', () => {
    const { data, changes } = message('parcours', 'direct', FINISHED);
    expect(data).toBe(UNCHANGED);
    expect(changes.join(' ')).toContain('« Démarrer » enregistrera à la date et à l\'heure du moment');
    expect(changes.join(' ')).not.toContain('Le relevé Fin manque');
    expect(message('parcours', 'direct', UNFINISHED).changes.join(' ')).toContain('Le relevé Fin manque');
  });

  it('saisie manuelle ↔ Parcours : seul l’écran et les nouvelles catégories', () => {
    for (const context of [AUTOMATIC, FINISHED, UNFINISHED]) {
      const there = message('manual', 'parcours', context);
      expect(there.intro).toBe('Votre chronique est une saisie manuelle. Vous allez la passer en Parcours.');
      expect(there.data).toBe(UNCHANGED);
      expect(there.changes).toHaveLength(2);
      const back = message('parcours', 'manual', context);
      expect(back.intro).toBe('Votre chronique est un Parcours. Vous allez la passer en saisie manuelle.');
      expect(back.data).toBe(UNCHANGED);
      expect(back.changes).toEqual(['La chronique s\'ouvre dans l\'interface complète (Protocole, Observation, Graphe).']);
    }
  });

  it('en direct → saisie manuelle : la Fin manquante est annoncée', () => {
    expect(message('direct', 'manual', FINISHED)).toMatchObject({
      intro: 'Votre chronique est une observation en direct. Vous allez la passer en saisie manuelle.',
      data: UNCHANGED,
      changes: ['L\'enregistrement en direct n\'est plus proposé : les relevés se saisissent et se corrigent à la main.'],
    });
    expect(message('direct', 'manual', UNFINISHED).changes[1])
      .toBe('Le relevé Fin manque : il faudra l\'ajouter pour voir les statistiques.');
  });

  it('chronomètre vide → Parcours : un Début est ajouté', () => {
    const { intro, data } = message('chronometer', 'parcours', EMPTY);
    expect(intro).toBe('Votre chronique est une observation au chronomètre. Vous allez la passer en Parcours.');
    expect(data).toBe(`${KEPT} Un relevé Début est ajouté : vous pourrez le modifier.`);
  });

  it('vers Vidéo : données inchangées, mais sans retour', () => {
    const { intro, data, back } = message('chronometer', 'video', FINISHED);
    expect(intro).toBe('Votre chronique est une observation au chronomètre. Vous allez la passer en observation sur une vidéo.');
    expect(data).toBe(UNCHANGED);
    expect(back).toMatch(/^Non réversible/);
  });

  it('en anglais', () => {
    expect(message('parcours', 'direct', FINISHED, enUS)).toMatchObject({
      intro: 'Your chronicle is a Pathway. You are about to turn it into a live observation.',
      data: 'Your data does not change: the protocol, readings and graph settings are kept.',
    });
  });
});
