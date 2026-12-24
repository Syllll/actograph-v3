import { reactive } from 'vue';

// État partagé : la détection vit dans `pages/Index.vue`, le rappel sur l'accueil.
const sharedState = reactive({
  /** Version proposée ; vide tant qu'aucune mise à jour n'est détectée. */
  version: '',
  showModal: false,
});

const methods = {
  propose: (version: string) => {
    sharedState.version = version;
    sharedState.showModal = true;
  },
  reopen: () => {
    sharedState.showModal = true;
  },
};

export const useAvailableUpdate = () => ({ sharedState, methods });
