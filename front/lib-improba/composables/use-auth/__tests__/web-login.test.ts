/**
 * @jest-environment jsdom
 * @jest-environment-options {"customExportConditions":["node","node-addons"]}
 */
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { type App } from 'vue';
import { Quasar } from 'quasar';
import { createI18n } from 'vue-i18n';
import WebLogin from 'src/pages/auth/login/WebLogin.vue';
import fr from 'src/i18n/fr';
import en from 'src/i18n/en-US';

const mockSession = { restoreFailed: false };
const mockLogin = jest.fn();
const mockNavigate = jest.fn();
jest.mock('@lib-improba/composables/use-auth', () => ({ useAuth: () => ({ sharedState: mockSession, methods: { login: mockLogin } }) }));
jest.mock('vue-router', () => ({
  useRoute: () => ({ query: { r: '/userspace/analyse' } }),
  useRouter: () => ({ replace: mockNavigate }),
}));

const env = process.env;
let wrapper: VueWrapper;

function openForm(localDemo = false) {
  process.env = {
    ...env, SITE_URL: 'https://site.test', SITE_API_URL: 'https://site.test/api',
    WEB_LOCAL_DEMO: String(localDemo),
  };
  const i18n = createI18n({ legacy: false, locale: 'fr', messages: { fr, 'en-US': en } });
  wrapper = mount(WebLogin, {
    global: {
      plugins: [i18n, { install(app: App) {
        Reflect.apply(Quasar.install, Quasar, [app, { config: {} }, { req: { headers: {} } }]);
      } }],
      stubs: { DPage: { template: '<main><slot /></main>' }, DCard: { template: '<div><slot /></div>' }, RouterLink: true },
    },
  });
}

afterEach(() => {
  mockSession.restoreFailed = false;
  wrapper.unmount();
  jest.clearAllMocks();
  process.env = env;
});

test('la démo affiche uniquement les identifiants fictifs et refuse les autres comptes', async () => {
  openForm(true);
  expect(wrapper.text()).toContain('Environnement local de test');
  expect(wrapper.findAll('a')).toHaveLength(0);
  const fill = wrapper.findAll('button').find(button => button.text() === fr.web.demoFill);
  await fill!.trigger('click');
  const login = wrapper.get('input[type=email]');
  expect((login.element as HTMLInputElement).value).toBe('student1@example.test');
  await login.setValue('unrelated@example.org');
  await wrapper.get('form').trigger('submit');
  await flushPromises();
  expect(mockLogin).not.toHaveBeenCalled();
  expect(wrapper.text()).toContain(fr.web.demoInvalid);
});

test('les erreurs de connexion sont traduites et le formulaire reprend la destination protégée', async () => {
  openForm();
  expect(wrapper.text()).not.toContain('Test-Local-2026');
  expect(wrapper.get('a[href="https://site.test/fr/get"]').exists()).toBe(true);
  expect(wrapper.get('a[href="https://site.test/fr/auth/login"]').exists()).toBe(true);
  mockLogin.mockRejectedValueOnce({ response: { status: 400 } });
  await wrapper.get('input[type=email]').setValue('student@example.test');
  const password = wrapper.get('input[type=password]');
  await password.setValue('wrong');
  await wrapper.get('form').trigger('submit');
  await flushPromises();
  expect(wrapper.text()).toContain(fr.web.invalid);
  expect((password.element as HTMLInputElement).value).toBe('');
  await password.setValue('correct');
  await wrapper.get('form').trigger('submit');
  await flushPromises();
  expect(mockNavigate).toHaveBeenCalledWith('/userspace/analyse');
});

test('après une panne, proposer le réessai ou la déconnexion sans redemander les identifiants', () => {
  mockSession.restoreFailed = true;
  openForm();
  expect(wrapper.text()).toContain(fr.web.restoreFailed);
  expect(wrapper.text()).toContain(fr.miniGraph.retry);
  expect(wrapper.text()).toContain(fr.web.signOut);
  expect(wrapper.find('input').exists()).toBe(false);
});
