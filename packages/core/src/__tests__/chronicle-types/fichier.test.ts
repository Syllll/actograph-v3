/**
 * Le type et l'interface voyagent dans `meta` du fichier `.jchronic` : la
 * production 3.1.3 conserve les clés de `meta` qu'elle ne connaît pas, mais
 * efface un `mode` inconnu. Ces tests figent ce contrat avec l'import actuel.
 */
import {
  CHRONICLE_TYPE_IDS,
  buildChronicleCreation,
  resolveChronicleInterface,
  resolveChronicleType,
} from '../../chronicle-types';
import { normalizeJchronicData, parseJchronicFile } from '../../import';

/** Écrit puis relit un fichier : `meta` y est copié tel quel par l'export. */
function throughFile(observation: { mode: string; meta: Record<string, unknown>; videoPath?: string }) {
  const content = JSON.stringify({ version: '1.0.0', observation: { name: 'Chronique', ...observation } });
  return normalizeJchronicData(parseJchronicFile(content)).observation;
}

describe('type et interface à travers un fichier .jchronic', () => {
  it.each(CHRONICLE_TYPE_IDS)('%s : type, mode et meta intacts', (id) => {
    const source = {
      ...buildChronicleCreation(id),
      ...(id === 'video' ? { videoPath: '/videos/essai.mp4' } : {}),
    };
    const read = throughFile(source);
    expect(read.meta).toEqual(source.meta);
    expect(read.mode).toBe(source.mode);
    expect(resolveChronicleType(read)).toBe(id);
  });

  it.each(['atelier', 'full'] as const)('Parcours : la préférence « %s » est conservée', (preference) => {
    const { mode, meta } = buildChronicleCreation('parcours');
    const read = throughFile({ mode, meta: { ...meta, interface: preference } });
    expect(read.meta).toMatchObject({ chronicleType: 'parcours', interface: preference });
    expect(resolveChronicleInterface(read)).toBe(preference);
  });

  it('fichier 3.1.13 sans type déclaré : lu Parcours, dans l’Atelier', () => {
    const read = throughFile({
      mode: 'calendar',
      meta: { entryMode: 'manual', endRequired: true, interface: 'parcours' },
    });
    expect(read.meta).not.toHaveProperty('chronicleType');
    expect(resolveChronicleType(read)).toBe('parcours');
    expect(resolveChronicleInterface(read)).toBe('atelier');
  });

  it('une valeur d’une version plus récente est gardée dans meta, pas effacée', () => {
    const read = throughFile({ mode: 'calendar', meta: { chronicleType: 'futur', interface: 'autre' } });
    expect(read.meta).toEqual({ chronicleType: 'futur', interface: 'autre' });
    expect(resolveChronicleType(read)).toBe('direct');
  });

  it('à l’inverse, un mode inconnu est effacé : le type ne peut pas y être enregistré', () => {
    expect(throughFile({ mode: 'parcours', meta: {} }).mode).toBeUndefined();
  });
});
