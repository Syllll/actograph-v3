import { createI18n } from 'vue-i18n';
import fr from 'src/i18n/fr/projects';
import en from 'src/i18n/en-US/projects';
import { snapshot, chronicleCount } from './use-projects/data';

jest.mock('@services/projects/index.service', () => ({ projectService: {} }));
jest.mock('quasar', () => ({ Notify: { create: jest.fn() } }));
jest.mock('src/utils/dialog-promise', () => ({ confirmDialog: jest.fn() }));
jest.mock('src/platform/runtime', () => ({ isWeb: false }));

const count = (locale: 'fr' | 'en', n: number, seconds: number) => {
  const i18n = createI18n({
    legacy: false,
    locale,
    messages: { fr: { projects: fr }, en: { projects: en } },
  });
  snapshot.value = undefined;
  return chronicleCount((key, k) => i18n.global.t(key, k), {
    id: 1,
    observationIds: Array.from({ length: n }, (_, i) => i),
    secondCodings: seconds,
  });
};

it('counts every chronicle of the project, the second observers included', () => {
  expect(count('fr', 10, 1)).toBe(
    '10 chroniques, dont 1 qui ne compte pas dans les statistiques'
  );
  expect(count('fr', 2, 1)).toBe(
    '2 chroniques, dont 1 qui ne compte pas dans les statistiques'
  );
  expect(count('fr', 12, 3)).toBe(
    '12 chroniques, dont 3 qui ne comptent pas dans les statistiques'
  );
  expect(count('fr', 1, 0)).toBe('1 chronique');
  expect(count('en', 10, 1)).toBe(
    '10 chronicles, 1 of which is not counted in the statistics'
  );
  expect(count('en', 2, 1)).toBe(
    '2 chronicles, 1 of which is not counted in the statistics'
  );
  expect(count('en', 12, 3)).toBe(
    '12 chronicles, 3 of which are not counted in the statistics'
  );
});
