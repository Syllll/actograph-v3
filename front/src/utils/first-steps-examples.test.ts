/**
 * @jest-environment jsdom
 * @jest-environment-options {"customExportConditions":["node","node-addons"]}
 */
import { mount } from '@vue/test-utils';
import { ref, type App } from 'vue';
import { Quasar } from 'quasar';
import FirstSteps from 'src/pages/userspace/home/_components/first-steps/Index.vue';

jest.mock('vue-i18n', () => ({ useI18n: () => ({ t: (key: string) => key, locale: ref('fr') }) }));

describe('exemples de l’accueil', () => {
  it('copie l’exemple Parcours à la demande, à côté de l’exemple existant', async () => {
    const wrapper = mount(FirstSteps, {
      global: {
        plugins: [{ install: (app: App) => Reflect.apply(Quasar.install, Quasar, [app, { config: {} }, { req: { headers: {} } }]) }],
        mocks: { $t: (key: string) => key },
      },
    });
    expect(wrapper.emitted('load-named-example')).toBeUndefined();
    await wrapper.find('[data-testid="example-parcours"]').trigger('click');
    expect(wrapper.emitted('load-named-example')).toEqual([['parcours']]);
    expect(wrapper.text()).toContain('helpLinks.exampleFaireLeCafe');
    wrapper.unmount();
  });
});
