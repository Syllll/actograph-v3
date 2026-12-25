/**
 * Plafonds contre un emballement de l'IA, tous réglables par variable
 * d'environnement. Relus à chaque appel : aucun redémarrage de module en test.
 */
import { isWebMode } from 'config/mode';

const DEFAULTS = {
  /** Relevés envoyés en un appel. */
  readingsPerCall: { variable: 'MCP_MAX_READINGS_PER_CALL', fallback: 5_000 },
  /** Relevés actifs d'une chronique après une écriture de l'IA. */
  readingsPerChronicle: {
    variable: 'MCP_MAX_READINGS_PER_CHRONICLE',
    // Le serveur web est partagé : plus bas, même sans le Compose fourni.
    fallback: isWebMode() ? 20_000 : 100_000,
  },
  /** Écritures par compte, sur une heure glissante. */
  writesPerHour: { variable: 'MCP_MAX_WRITES_PER_HOUR', fallback: 300 },
  /** Créations par compte, sur 24 heures glissantes. */
  creationsPerDay: { variable: 'MCP_MAX_CREATIONS_PER_DAY', fallback: 100 },
  /** Chroniques par appel à `delete_chronicles`. */
  deletionsPerCall: { variable: 'MCP_MAX_DELETIONS_PER_CALL', fallback: 50 },
  /** Photographies par chronique, sans compter celles épinglées. */
  snapshotsPerChronicle: {
    variable: 'MCP_MAX_SNAPSHOTS_PER_CHRONICLE',
    fallback: 30,
  },
  /** Octets de photographies stockées par compte. */
  snapshotBytesPerUser: {
    variable: 'MCP_MAX_SNAPSHOT_BYTES',
    fallback: 50 * 1024 * 1024,
  },
  /** Durée de vie d'une intervention. */
  retentionDays: { variable: 'MCP_RETENTION_DAYS', fallback: 30 },
  /** Durée de vie d'une demande de confirmation. */
  confirmationMinutes: { variable: 'MCP_CONFIRMATION_MINUTES', fallback: 10 },
};

export type WriteLimit = keyof typeof DEFAULTS;

/** Une valeur illisible, nulle ou négative laisse le défaut : jamais « sans limite ». */
export function writeLimit(name: WriteLimit): number {
  const { variable, fallback } = DEFAULTS[name];
  const configured = Number(process.env[variable]);
  return Number.isSafeInteger(configured) && configured > 0
    ? configured
    : fallback;
}

export const MINUTE = 60_000;
export const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;

/** Un enregistrement sans relevé depuis ce délai est tenu pour abandonné. */
export const LIVE_RECORDING_MS = 15 * MINUTE;
/** Fenêtre où plusieurs petites suppressions comptent comme une seule. */
export const EMPTYING_WINDOW_MS = 30 * MINUTE;
