import { buildManualChronicleMeta } from '../../utils/chronicle-templates';
import { normalizeChronicleInterface } from '../../utils/chronicle-interface';

describe('normalizeChronicleInterface', () => {
  it('lit parcours', () => {
    expect(normalizeChronicleInterface({ interface: 'parcours' })).toBe('parcours');
  });

  it('renvoie null pour une clé absente ou toute autre valeur', () => {
    for (const meta of [undefined, null, 'parcours', [], {}, { interface: null }, { interface: '' },
      { interface: 'Parcours' }, { interface: 'atelier' }, { interface: 1 }, { interface: { name: 'parcours' } }]) {
      expect(normalizeChronicleInterface(meta)).toBeNull();
    }
  });

  it('le modèle Parcours écrit la préférence, le modèle classique non', () => {
    expect(normalizeChronicleInterface(buildManualChronicleMeta('parcours'))).toBe('parcours');
    expect(normalizeChronicleInterface(buildManualChronicleMeta('classic'))).toBeNull();
    expect(buildManualChronicleMeta()).not.toHaveProperty('interface');
  });
});
