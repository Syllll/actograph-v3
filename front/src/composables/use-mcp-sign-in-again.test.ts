/** @jest-environment jsdom */
import { rememberMcpPreferences, takeMcpPreferencesReturn } from 'src/platform/mcp-preferences-return';
import { useMcpSignInAgain } from './use-mcp-sign-in-again';

const mockLogout = jest.fn();
const mockNotify = jest.fn();
const mockObservation = {
  sharedState: { currentObservation: null as object | null },
  methods: { closeObservation: jest.fn() },
};
jest.mock('quasar', () => ({ useQuasar: () => ({ notify: mockNotify }) }));
jest.mock('vue-i18n', () => ({ useI18n: () => ({ t: (key: string) => key }) }));
jest.mock('vue-router', () => ({ useRouter: () => ({}) }));
jest.mock('@lib-improba/composables/use-auth', () => ({ useAuth: () => ({ methods: { logout: mockLogout } }) }));
jest.mock('./use-observation', () => ({ useObservation: () => mockObservation }));

beforeEach(() => {
  jest.clearAllMocks();
  sessionStorage.clear();
  mockObservation.sharedState.currentObservation = null;
});

it('signs out and comes back to the settings once', async () => {
  await useMcpSignInAgain()(rememberMcpPreferences);
  expect(mockLogout).toHaveBeenCalledTimes(1);
  expect(takeMcpPreferencesReturn()).toBe(true);
  expect(takeMcpPreferencesReturn()).toBe(false);
});

it('stays signed in while readings of the open chronicle are not saved', async () => {
  mockObservation.sharedState.currentObservation = { id: 1 };
  mockObservation.methods.closeObservation.mockResolvedValueOnce(false);
  await useMcpSignInAgain()(rememberMcpPreferences);
  expect(mockLogout).not.toHaveBeenCalled();
  expect(mockNotify).toHaveBeenCalled();
  expect(takeMcpPreferencesReturn()).toBe(false);
  mockObservation.methods.closeObservation.mockResolvedValueOnce(true);
  await useMcpSignInAgain()(rememberMcpPreferences);
  expect(mockLogout).toHaveBeenCalledTimes(1);
});
