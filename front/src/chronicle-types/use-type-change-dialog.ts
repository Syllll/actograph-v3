/**
 * Branche `requestChronicleTypeChange()` sur le dialogue de conversion. À
 * appeler une seule fois, dans la mise en page de l'espace utilisateur.
 */
import { onUnmounted } from 'vue';
import { createDialog } from '@lib-improba/utils/dialog.utils';
import { useObservation } from 'src/composables/use-observation';
import ConvertChronicleDialog from 'src/components/chronicle-type/ConvertChronicleDialog.vue';
import { registerChronicleTypeChangeHandler } from './type-change-request';

export const useChronicleTypeChangeDialog = () => {
  const { sharedState } = useObservation();
  let open = false;

  const unregister = registerChronicleTypeChangeHandler(async () => {
    if (open || !sharedState.currentObservation) return;
    open = true;
    try {
      // Le dialogue convertit, notifie et navigue lui-même.
      await createDialog({ component: ConvertChronicleDialog });
    } finally {
      open = false;
    }
  });
  onUnmounted(unregister);
};
