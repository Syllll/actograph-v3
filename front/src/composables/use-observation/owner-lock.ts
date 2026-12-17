export interface ObservationLock {
  id: number;
  release: () => void;
}

/** Le callback Web Locks retient le verrou jusqu'à la fermeture ou au changement de chronique. */
export function requestObservationLock(id: number, retry = false): Promise<ObservationLock | null> {
  if (!navigator.locks) return Promise.resolve(null);
  // WebKit peut signaler la fermeture de l'onglet avant de libérer son verrou.
  // Seul le clic explicite sur « Réessayer » attend brièvement la libération.
  const controller = retry ? new AbortController() : null;
  const timeout = controller ? window.setTimeout(() => controller.abort(), 2000) : undefined;
  const options = controller ? { signal: controller.signal } : { ifAvailable: true };
  return new Promise<ObservationLock | null>((resolve) => {
    void navigator.locks.request(`actograph-owner-${id}`, options, (lock) => {
      if (!lock) {
        resolve(null);
        return;
      }
      return new Promise<void>((release) => resolve({ id, release }));
    }).catch(() => resolve(null));
  }).finally(() => window.clearTimeout(timeout));
}
