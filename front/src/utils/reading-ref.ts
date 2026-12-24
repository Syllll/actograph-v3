import { getReadingRef } from '@actograph/core';

interface IdentifiedReading {
  id?: number | null;
  tempId?: string | null;
}

/**
 * Référence actuelle d'un relevé désigné plus tôt : il a pu recevoir son
 * identifiant entre-temps (`tmp:…` devient `id:…`).
 */
export function currentReadingRef(readings: readonly IdentifiedReading[], ref: string): string {
  const reading = ref.startsWith('tmp:') && readings.find(({ tempId }) => !!tempId && `tmp:${tempId}` === ref);
  return reading ? getReadingRef(reading as Parameters<typeof getReadingRef>[0]) : ref;
}
