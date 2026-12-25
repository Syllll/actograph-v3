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
import { chunks, insertReadings, overwriteReadings } from './save-readings';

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
    const changed: SnapshotReading[] = [];
    const missing: SnapshotReading[] = [];
    for (const reading of wanted) {
      const row = byId.get(reading.id);
      // L'application ne détruit aucun relevé ; si une ligne manquait quand
      // même, mieux vaut un nouvel identifiant qu'un relevé perdu.
      if (!row) missing.push(reading);
      else if (differs(row, reading)) changed.push(reading);
      else if (row.deletedAt) undeleted.push(reading.id);
    }
    for (const ids of chunks(undeleted)) {
      await manager.update(
        Reading,
        { id: In(ids) },
        { deletedAt: null as any },
      );
    }
    await overwriteReadings(manager, chronicleId, changed);
    await insertReadings(manager, chronicleId, missing);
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
