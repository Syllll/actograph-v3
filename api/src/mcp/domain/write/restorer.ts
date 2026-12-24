import { ActivityGraph } from '@core/observations/entities/activity-graph.entity';
import { Observation } from '@core/observations/entities/observation.entity';
import { Protocol } from '@core/observations/entities/protocol.entity';
import { Reading } from '@core/observations/entities/reading.entity';
import { Injectable } from '@nestjs/common';
import { EntityManager, In } from 'typeorm';
import type {
  ChronicleSnapshotV1,
  SnapshotReading,
} from '../../contracts/snapshot';
import type { OwnedChronicle } from '../owned-chronicles';

const CHUNK = 500;
/** Colonnes d'un relevé écrites par une restauration. */
const RESTORED = [
  'name',
  'description',
  'type',
  'dateTime',
  'sortOrder',
  'tempId',
  'updatedAt',
  'deletedAt',
] as const;

/**
 * Ramène une chronique à une photographie, sur place et par identifiant :
 * l'interface ouverte et l'IA gardent des identifiants valables.
 *
 * Un relevé absent de la photographie finit supprimé, qu'il ait été ajouté
 * depuis ou que l'utilisateur l'ait supprimé avant : ce dernier ne revient pas.
 * `videoPath` n'est jamais écrit.
 */
@Injectable()
export class Restorer {
  /**
   * `current` : la chronique visée, chargée et verrouillée dans cette
   * transaction, corbeille comprise. Les identifiants de la photographie ne
   * servent qu'à retrouver des relevés de cette chronique-là.
   */
  async restore(
    manager: EntityManager,
    current: OwnedChronicle,
    snapshot: ChronicleSnapshotV1,
  ): Promise<void> {
    const { name, description, mode, meta } = snapshot.observation;
    await manager.update(
      Observation,
      { id: current.id },
      {
        name,
        description,
        meta: meta as Observation['meta'],
        // Les vieilles chroniques ont un mode nul, lu comme « calendrier ».
        ...(mode !== current.mode && { mode: mode as Observation['mode'] }),
        deletedAt: null as any,
      },
    );
    await this.child(manager, Protocol, current.id, snapshot.protocol);
    await this.child(
      manager,
      ActivityGraph,
      current.id,
      snapshot.activityGraph,
    );
    await this.readings(manager, current.id, snapshot.readings);
  }

  /** Une seule ligne par chronique, supprimées comprises : jamais de remplacement. */
  private async child(
    manager: EntityManager,
    entity: typeof Protocol | typeof ActivityGraph,
    chronicleId: number,
    values: ChronicleSnapshotV1['protocol'] | { name: string | null } | null,
  ): Promise<void> {
    const row = await manager
      .createQueryBuilder<Protocol | ActivityGraph>(entity, 'child')
      .where('child."observationId" = :chronicleId', { chronicleId })
      .withDeleted()
      .getOne();
    if (!values) {
      if (row && !row.deletedAt) {
        await manager.softDelete(entity, { id: row.id });
      }
    } else if (row) {
      await manager.update(
        entity,
        { id: row.id },
        { ...values, deletedAt: null as any },
      );
    } else {
      await manager.insert(entity, {
        ...values,
        observation: { id: chronicleId },
      });
    }
  }

  private async readings(
    manager: EntityManager,
    chronicleId: number,
    wanted: SnapshotReading[],
  ): Promise<void> {
    const rows = await manager
      .createQueryBuilder(Reading, 'reading')
      .where('reading."observationId" = :chronicleId', { chronicleId })
      .withDeleted()
      .getMany();
    const byId = new Map(rows.map((row) => [row.id, row]));
    const kept = new Set(wanted.map(({ id }) => id));

    const removed = rows.filter((row) => !row.deletedAt && !kept.has(row.id));
    for (const chunk of chunks(removed)) {
      await manager.softDelete(Reading, { id: In(chunk.map(({ id }) => id)) });
    }

    const undeleted: number[] = [];
    const changed: Partial<Reading>[] = [];
    const missing: Partial<Reading>[] = [];
    for (const reading of wanted) {
      const { id, ...fields } = reading;
      const values = {
        ...fields,
        type: fields.type as Reading['type'],
        dateTime: new Date(fields.dateTime),
        observation: { id: chronicleId } as Observation,
      };
      const row = byId.get(id);
      // L'application ne détruit aucun relevé ; si une ligne manquait quand
      // même, mieux vaut un nouvel identifiant qu'un relevé perdu.
      if (!row) missing.push(values);
      else if (differs(row, reading)) changed.push({ id, ...values });
      else if (row.deletedAt) undeleted.push(id);
    }
    for (const ids of chunks(undeleted)) {
      await manager.update(
        Reading,
        { id: In(ids) },
        { deletedAt: null as any },
      );
    }
    // Un décalage de milliers de relevés s'annule par lots : l'identifiant
    // existe toujours, l'insertion devient donc une mise à jour. La liste des
    // colonnes est explicite : sans elle, TypeORM omet `id` sur PostgreSQL.
    for (const values of chunks(changed)) {
      await manager
        .createQueryBuilder()
        .insert()
        .into(Reading, ['id', 'observation', ...RESTORED])
        .values(
          values.map((value) => ({
            ...value,
            updatedAt: new Date(),
            deletedAt: null as any,
          })),
        )
        .orUpdate([...RESTORED], ['id'])
        .updateEntity(false)
        .execute();
    }
    for (const values of chunks(missing)) await manager.insert(Reading, values);
  }
}

function differs(row: Reading, wanted: SnapshotReading): boolean {
  return (
    row.type !== wanted.type ||
    (row.name ?? null) !== wanted.name ||
    (row.description ?? null) !== wanted.description ||
    row.dateTime.getTime() !== new Date(wanted.dateTime).getTime() ||
    (row.sortOrder ?? null) !== wanted.sortOrder ||
    (row.tempId ?? null) !== wanted.tempId
  );
}

function chunks<T>(items: T[]): T[][] {
  const result: T[][] = [];
  for (let start = 0; start < items.length; start += CHUNK) {
    result.push(items.slice(start, start + CHUNK));
  }
  return result;
}
