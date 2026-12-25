import { Observation } from '@core/observations/entities/observation.entity';
import { Reading } from '@core/observations/entities/reading.entity';
import { Injectable } from '@nestjs/common';
import { toUserId, UserId } from '../contracts/context';
import { parseChronicleId } from '../contracts/ids';
import { McpDb } from '../db/mcp-db';
import { RateLimit } from './limits';

/** Soit 20 appels par minute sur une chronique de 20 000 relevés. */
const READINGS_PER_MINUTE = 400_000;
/** Plus qu'aucun outil n'en accepte. */
const MAX_IDS = 100;

/**
 * Débit par compte, compté en relevés : presque tous les outils chargent la
 * chronique entière, leur coût suit donc sa taille et non le nombre d'appels.
 * La taille est comptée par la base, sans charger les relevés.
 */
@Injectable()
export class ReadingsBudget {
  private readonly budget = new RateLimit(READINGS_PER_MINUTE);

  constructor(private readonly db: McpDb) {}

  /** Faux : budget dépassé jusqu'à la minute suivante. */
  async take(id: UserId, args: unknown): Promise<boolean> {
    const userId = toUserId(id);
    const ids = chronicleIds(args);
    if (!ids.length) return true;
    const count = await this.db.read((manager) =>
      manager
        .createQueryBuilder(Reading, 'reading')
        .innerJoin(
          Observation,
          'observation',
          'observation.id = reading."observationId"',
        )
        .where('observation."userId" = :userId', { userId })
        .andWhere('observation.id IN (:...ids)', { ids })
        .getCount(),
    );
    return this.budget.take(userId, count);
  }
}

/** Les chroniques nommées par un appel ; l'outil refusera les identifiants faux. */
function chronicleIds(args: unknown): number[] {
  if (typeof args !== 'object' || args === null) return [];
  const { id, chronicleId, ids } = args as Record<string, unknown>;
  const given = [id, chronicleId, ...(Array.isArray(ids) ? ids : [])];
  const found = given.slice(0, MAX_IDS).flatMap((text) => {
    try {
      return [parseChronicleId('web', text)];
    } catch {
      return [];
    }
  });
  return [...new Set(found)];
}
