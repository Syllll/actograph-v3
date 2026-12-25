/**
 * Place dont dispose la barre du graphe. Mesurée sur la barre, pas sur la
 * fenêtre : le menu latéral et le panneau de droite la rétrécissent aussi.
 */
import { computed, ref } from 'vue';

/** `large` : icônes et libellés ; `medium` : libellés seuls ; `small` : icônes seules. */
export type GraphBarDensity = 'large' | 'medium' | 'small';

export function useBarDensity(largeFrom: number, mediumFrom: number) {
  const width = ref(largeFrom);
  const density = computed<GraphBarDensity>(() => {
    if (width.value >= largeFrom) return 'large';
    return width.value >= mediumFrom ? 'medium' : 'small';
  });
  const onResize = (size: { width: number }) => { width.value = size.width; };
  return { density, onResize };
}
