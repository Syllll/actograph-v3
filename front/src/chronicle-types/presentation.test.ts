import { CHRONICLE_TYPE_IDS, getChronicleTypeDefinition } from '@actograph/core';
import fr from 'src/i18n/fr';
import enUS from 'src/i18n/en-US';
import { CHRONICLE_TYPE_ORDER, CHRONICLE_TYPE_PRESENTATION } from './presentation';

const text = (messages: unknown, key: string): unknown =>
  key.split('.').reduce<unknown>((node, part) => (node as Record<string, unknown> | undefined)?.[part], messages);

describe('présentation des types de chronique', () => {
  it('le menu contient chaque type du registre une fois', () => {
    expect([...CHRONICLE_TYPE_ORDER].sort()).toEqual([...CHRONICLE_TYPE_IDS].sort());
    expect(Object.keys(CHRONICLE_TYPE_PRESENTATION).sort()).toEqual([...CHRONICLE_TYPE_IDS].sort());
  });

  it.each(CHRONICLE_TYPE_IDS)('%s : textes en français et en anglais', (id) => {
    const {
      labelKey, longLabelKey, descriptionKey, currentPhraseKey, targetPhraseKey,
    } = CHRONICLE_TYPE_PRESENTATION[id];
    for (const messages of [fr, enUS]) {
      for (const key of [labelKey, longLabelKey, descriptionKey, currentPhraseKey, targetPhraseKey]) {
        expect([key, text(messages, key)]).toEqual([key, expect.any(String)]);
      }
    }
  });

  it('icône et couleur distinguent les types', () => {
    const values = Object.values(CHRONICLE_TYPE_PRESENTATION);
    expect(new Set(values.map((value) => value.icon)).size).toBe(values.length);
    expect(new Set(values.map((value) => value.color)).size).toBe(values.length);
  });

  it.each(CHRONICLE_TYPE_IDS)('%s : les champs de création suivent les règles du type', (id) => {
    const { creationFields } = CHRONICLE_TYPE_PRESENTATION[id];
    const { timeBasis, video } = getChronicleTypeDefinition(id);
    expect(creationFields.includes('timeBasis')).toBe(timeBasis === 'any');
    expect(creationFields.includes('video')).toBe(video === 'required');
  });

  it('un Parcours ne demande que son nom', () => {
    expect(CHRONICLE_TYPE_PRESENTATION.parcours.creationFields).toEqual([]);
  });
});
