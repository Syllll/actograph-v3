import { ref, shallowRef } from 'vue';
import type { ProjectCandidate } from '@actograph/core';

/** The chronicles that can enter a project: read once while the groups are open, one
 * request at a time. After a failure, the next call asks again. */
export function useCandidates(
  read: () => Promise<ProjectCandidate[]>,
  report: (e: unknown) => void
) {
  const candidates = shallowRef<ProjectCandidate[]>([]);
  const loading = ref(false);
  let running: Promise<void> | undefined;
  let known = false;
  let turn = 0;
  async function ask() {
    const mine = turn;
    loading.value = true;
    try {
      const found = await read();
      if (mine !== turn) return;
      candidates.value = found;
      known = true;
    } catch (e) {
      if (mine === turn) report(e);
    } finally {
      if (mine === turn) {
        loading.value = false;
        running = undefined;
      }
    }
  }
  return {
    candidates,
    loading,
    load: () => (known ? Promise.resolve() : (running ??= ask())),
    forget() {
      turn++;
      known = false;
      running = undefined;
      loading.value = false;
      candidates.value = [];
    },
  };
}
