import { Observation } from '@core/observations/entities/observation.entity';
import { Reading } from '@core/observations/entities/reading.entity';
import { EntityManager } from 'typeorm';
import type { SnapshotReading } from '../../contracts/snapshot';

const CHUNK = 500;
/** Colonnes d'un relevé réécrites sur une ligne existante. */
const WRITTEN = [
  'name',
  'description',
  'type',
  'dateTime',
  'sortOrder',
  'tempId',
  'updatedAt',
  'deletedAt',
] as const;

export type NewReading = Omit<SnapshotReading, 'id'>;

const toRow = (chronicleId: number, reading: NewReading) => ({
  name: reading.name,
  description: reading.description,
  type: reading.type as Reading['type'],
  dateTime: new Date(reading.dateTime),
  sortOrder: reading.sortOrder,
  tempId: reading.tempId,
  observation: { id: chronicleId } as Observation,
});

/** Ajoute des relevés par lots, sans relire la chronique. */
export async function insertReadings(
  manager: EntityManager,
  chronicleId: number,
  readings: readonly NewReading[],
): Promise<void> {
  for (const chunk of chunks(readings)) {
    await manager.insert(
      Reading,
      chunk.map((reading) => toRow(chronicleId, reading)),
    );
  }
}

/**
 * Réécrit par lots des relevés qui existent, supprimés compris : ils
 * redeviennent actifs. Les identifiants doivent venir de cette chronique.
 */
export async function overwriteReadings(
  manager: EntityManager,
  chronicleId: number,
  readings: readonly SnapshotReading[],
): Promise<void> {
  // L'identifiant existe toujours, l'insertion devient donc une mise à jour. La
  // liste des colonnes est explicite : sans elle, TypeORM omet `id` sur
  // PostgreSQL.
  for (const chunk of chunks(readings)) {
    await manager
      .createQueryBuilder()
      .insert()
      .into(Reading, ['id', 'observation', ...WRITTEN])
      .values(
        chunk.map((reading) => ({
          id: reading.id,
          ...toRow(chronicleId, reading),
          updatedAt: new Date(),
          deletedAt: null as any,
        })),
      )
      .orUpdate([...WRITTEN], ['id'])
      .updateEntity(false)
      .execute();
  }
}

export function chunks<T>(items: readonly T[]): T[][] {
  const result: T[][] = [];
  for (let start = 0; start < items.length; start += CHUNK) {
    result.push(items.slice(start, start + CHUNK));
  }
  return result;
}
