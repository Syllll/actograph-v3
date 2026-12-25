import { useQuasar } from 'quasar';
import { useI18n } from 'vue-i18n';
import { useRouter } from 'vue-router';
import { useAuth } from '@lib-improba/composables/use-auth';
import { useObservation } from './use-observation';

/** Web : termine la session pour en ouvrir une récente, sans perdre de relevés. */
export function useMcpSignInAgain() {
  const $q = useQuasar();
  const { t } = useI18n();
  const auth = useAuth(useRouter());
  const observation = useObservation();

  /** `beforeSignOut` note où revenir : la déconnexion recharge la page. */
  return async (beforeSignOut: () => void) => {
    if (observation.sharedState.currentObservation && !await observation.methods.closeObservation()) {
      $q.notify({ type: 'negative', message: t('mcp.signInAgain.unsaved') });
      return;
    }
    beforeSignOut();
    await auth.methods.logout();
  };
}
