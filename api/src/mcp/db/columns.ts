import { isWebMode } from 'config/mode';
import { ColumnOptions } from 'typeorm';

/**
 * Instant en millisecondes depuis l'époque Unix, comme `web_sessions`.
 *
 * SQLite range déjà ses entiers sur 64 bits, PostgreSQL exige BIGINT et le
 * pilote `pg` le rend sous forme de texte : l'API ne doit voir que des nombres.
 */
export const epochMs = (options: ColumnOptions = {}): ColumnOptions => ({
  ...options,
  type: isWebMode() ? 'bigint' : 'integer',
  transformer: {
    to: (time: number | null) => time,
    from: (time: string | number | null) =>
      typeof time === 'string' ? Number(time) : time,
  },
});
