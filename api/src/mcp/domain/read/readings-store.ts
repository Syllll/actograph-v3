import { ReadingTypeEnum } from '@actograph/core';
import { Reading } from '@core/observations/entities/reading.entity';
import { Brackets, EntityManager, SelectQueryBuilder } from 'typeorm';
import type { SnapshotReading } from '../../contracts/snapshot';

/**
 * Lectures SQL des relevés. Aucune ne vérifie le propriétaire : elles prennent
 * une chronique que `OwnedChronicles.load` a rendue, jamais un identifiant reçu.
 *
 * L'API n'a qu'un fil. SQLite répond sans jamais rendre la main, et TypeORM met
 * plusieurs secondes à construire 100 000 entités : tout se lit donc en lignes
 * brutes, par lots, avec une pause entre deux lots.
 */
type Owned = { id: number };

/** Relevés lus d'un coup : quelques dizaines de millisecondes au plus. */
const CHUNK = 2_000;

/** Laisse passer les autres demandes avant de continuer. */
export const breathe = () =>
  new Promise<void>((resolve) => setImmediate(resolve));

interface RawReading {
  id: number;
  type: string;
  name: string | null;
  description: string | null;
  dateTime: Date | string;
  /** `pg` rend un BIGINT sous forme de texte. */
  sortOrder: number | string | null;
  tempId: string | null;
}

/** Place d'un relevé dans l'ordre de l'application (`compareReadingsByTime`). */
export interface Position {
  ms: number;
  rank: number;
  id: number;
}

export const comparePositions = (a: Position, b: Position): number =>
  a.ms - b.ms || a.rank - b.rank || a.id - b.id;

export const positionOf = (reading: SnapshotReading): Position => ({
  ms: Date.parse(reading.dateTime),
  rank: reading.sortOrder ?? reading.id,
  id: reading.id,
});

/** Critères de `get_readings`, déjà vérifiés. */
export interface ReadingFilter {
  from?: Date;
  to?: Date;
  types?: string[];
  /** Observables gardés : les autres types de relevés sont alors écartés. */
  names?: string[];
}

export interface RowCount {
  rows: number;
  /** Relevés de type `data`, commentaires compris. */
  data: number;
}

const RANK = 'COALESCE(reading."sortOrder", reading.id)';
const DATA = `reading.type = '${ReadingTypeEnum.DATA}'`;

/** MIN, MAX et lignes brutes : SQLite rend du texte UTC sans fuseau. */
export function rawDate(value: Date | string): Date {
  return value instanceof Date
    ? value
    : new Date(value.replace(' ', 'T') + 'Z');
}

const toReading = (row: RawReading): SnapshotReading => ({
  id: row.id,
  type: row.type,
  name: row.name,
  description: row.description,
  dateTime: rawDate(row.dateTime).toISOString(),
  sortOrder: row.sortOrder === null ? null : Number(row.sortOrder),
  tempId: row.tempId,
});

const rowsOf = (manager: EntityManager, { id }: Owned) =>
  manager
    .createQueryBuilder()
    .from(Reading, 'reading')
    .where('reading."observationId" = :observation', { observation: id })
    .andWhere('reading."deletedAt" IS NULL');

const selectColumns = <T extends object>(query: SelectQueryBuilder<T>) =>
  query
    .select('reading.id', 'id')
    .addSelect('reading.type', 'type')
    .addSelect('reading.name', 'name')
    .addSelect('reading.description', 'description')
    .addSelect('reading."dateTime"', 'dateTime')
    .addSelect('reading."sortOrder"', 'sortOrder')
    .addSelect('reading."tempId"', 'tempId');

/** Le calcul passe par un alias : TypeORM lirait mal une expression triée. */
const inOrder = <T extends object>(query: SelectQueryBuilder<T>) =>
  query
    .addSelect(RANK, 'position')
    .orderBy('reading."dateTime"', 'ASC')
    .addOrderBy('"position"', 'ASC')
    .addOrderBy('reading.id', 'ASC');

function applyFilter<T extends object>(
  query: SelectQueryBuilder<T>,
  { from, to, types, names }: ReadingFilter,
) {
  if (from) query.andWhere('reading."dateTime" >= :from', { from });
  if (to) query.andWhere('reading."dateTime" <= :to', { to });
  if (types) query.andWhere('reading.type IN (:...types)', { types });
  if (names?.length) {
    query.andWhere(`${DATA} AND reading.name IN (:...names)`, { names });
  } else if (names) query.andWhere('1 = 0');
  return query;
}

export async function countRows(
  manager: EntityManager,
  chronicle: Owned,
  filter: ReadingFilter = {},
): Promise<RowCount> {
  const row = await applyFilter(rowsOf(manager, chronicle), filter)
    .select('COUNT(*)', 'rows')
    .addSelect(`SUM(CASE WHEN ${DATA} THEN 1 ELSE 0 END)`, 'data')
    .getRawOne<{ rows: number | string; data: number | string | null }>();
  return { rows: Number(row?.rows), data: Number(row?.data ?? 0) };
}

/**
 * Tous les relevés, dans l'ordre de l'application, par lots. Rend la
 * main entre deux lots, sauf pendant une écriture sur SQLite, dont l'unique
 * connexion montrerait la transaction inachevée au reste de l'application.
 */
export async function* readingChunks(
  manager: EntityManager,
  chronicle: Owned,
): AsyncGenerator<SnapshotReading[]> {
  const pause =
    manager.connection.options.type === 'postgres' ||
    !manager.queryRunner?.isTransactionActive;
  // L'ordre d'abord : trier à chaque lot relirait toute la chronique.
  const order = await inOrder(
    rowsOf(manager, chronicle).select('reading.id', 'id'),
  ).getRawMany<{ id: number }>();
  for (let start = 0; start < order.length; start += CHUNK) {
    if (pause) await breathe();
    const ids = order.slice(start, start + CHUNK).map(({ id }) => id);
    const rows = await selectColumns(rowsOf(manager, chronicle))
      .andWhere('reading.id IN (:...ids)', { ids })
      .getRawMany<RawReading>();
    const byId = new Map(rows.map((row) => [row.id, row]));
    yield ids.flatMap((id) => {
      const row = byId.get(id);
      return row ? [toReading(row)] : [];
    });
  }
}

/** Les relevés qui suivent `after`, dans l'ordre de l'application. */
export async function readingPage(
  manager: EntityManager,
  chronicle: Owned,
  filter: ReadingFilter,
  after: Position | null,
  limit?: number,
): Promise<SnapshotReading[]> {
  const query = applyFilter(selectColumns(rowsOf(manager, chronicle)), filter);
  if (after) {
    // `>=` seul sait se servir de l'index ; le reste départage un même instant.
    query
      .andWhere('reading."dateTime" >= :afterTime')
      .andWhere(
        new Brackets((where) =>
          where
            .where('reading."dateTime" > :afterTime')
            .orWhere(`${RANK} > :afterRank`)
            .orWhere(`(${RANK} = :afterRank AND reading.id > :afterId)`),
        ),
        {
          afterTime: new Date(after.ms),
          afterRank: after.rank,
          afterId: after.id,
        },
      );
  }
  const rows = await inOrder(query).limit(limit).getRawMany<RawReading>();
  return rows.map(toReading);
}

/** Un relevé de cette chronique, ou `null`. */
export async function findReading(
  manager: EntityManager,
  chronicle: Owned,
  id: number,
): Promise<SnapshotReading | null> {
  const row = await selectColumns(rowsOf(manager, chronicle))
    .andWhere('reading.id = :id', { id })
    .getRawOne<RawReading>();
  return row ? toReading(row) : null;
}

/** Noms employés par les relevés, commentaires seulement s'ils sont cherchés. */
export async function usedNames(
  manager: EntityManager,
  chronicle: Owned,
  { comments }: { comments: boolean },
): Promise<string[]> {
  const rows = await rowsOf(manager, chronicle)
    .andWhere(DATA)
    .andWhere(`reading.name ${comments ? '' : 'NOT '}LIKE '#%'`)
    .select('reading.name', 'name')
    .addSelect('MIN(reading.id)', 'first')
    .groupBy('reading.name')
    .orderBy('"first"', 'ASC')
    .getRawMany<{ name: string }>();
  return rows.map(({ name }) => name).filter(Boolean);
}
