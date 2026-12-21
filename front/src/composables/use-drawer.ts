import { computed, reactive } from 'vue';
import { Screen } from 'quasar';
import { isWeb } from 'src/platform/runtime';

// Use available space, including when a phone is rotated or a window resized.
export const compactWorkspace = computed(() => isWeb && Screen.width < 1024);

const sharedState = reactive({
  showDrawer: true,
  // Icon rail: drawer stays open, labels hide. Toggle lives on the drawer.
  mini: false,
});

export const useDrawer = () => {
  return {
    sharedState,
  };
};
