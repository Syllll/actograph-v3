import { randomUUID } from 'node:crypto';
import { EntityManager } from 'typeorm';
import {
  bindProjectFile,
  IProtocolItem,
  normalizeJchronicData,
  ProjectFile,
  projectSource,
  resolvePortableGraphPreferencesOnImport,
} from '@actograph/core';
import { Observation } from '../observations/entities/observation.entity';
import { Protocol } from '../observations/entities/protocol.entity';
import { Reading } from '../observations/entities/reading.entity';
import { assertObservationQuota } from '../observations/services/observation-quota';

/** A single reservation, no nested transaction. Keep exported item order,
 * including ties, and never spread input onto database entities. */
export async function insertProjectFile(
  manager: EntityManager,
  userId: number,
  file: ProjectFile,
) {
  await assertObservationQuota(manager, userId, file.chronicles.length);
  const names = new Set(
    (
      await manager.find(Observation, {
        select: { name: true },
        where: { user: { id: userId } },
      })
    ).map((o) => o.name),
  );
  const sources = [];
  for (const c of file.chronicles) {
    const { observation: o, readings } = normalizeJchronicData(c);
    let name = o.name;
    for (let n = 2; names.has(name); n++) name = o.name + ' (' + n + ')';
    names.add(name);
    const saved = await manager.save(
      Observation,
      manager.create(Observation, {
        name,
        description: o.description,
        mode: o.mode,
        meta: o.meta,
        videoPath: o.videoPath,
        user: { id: userId },
      }),
    );
    const observation = { id: saved.id };
    const items = (c.protocol?.items ?? []).map((cat) => ({
      ...cat,
      id: randomUUID(),
      children: (cat.children ?? []).map((x) => ({ ...x, id: randomUUID() })),
    })) as IProtocolItem[];
    if (c.protocol) {
      const ids = new Map(items.map((item) => [item.name, item.id]));
      for (const cat of items)
        for (const item of [cat, ...(cat.children ?? [])]) {
          item.graphPreferences = resolvePortableGraphPreferencesOnImport(
            item.graphPreferences,
            ids,
          );
        }
      await manager.insert(Protocol, {
        observation,
        name: c.protocol.name,
        description: c.protocol.description,
        items: JSON.stringify(items),
      });
    }
    for (let i = 0; i < readings.length; i += 200) {
      await manager.insert(
        Reading,
        readings.slice(i, i + 200).map((r) => ({
          observation,
          name: r.name,
          description: r.description,
          dateTime: r.dateTime,
          type: r.type,
          sortOrder: r.sortOrder,
        })),
      );
    }
    sources.push(projectSource({ ...saved, items }));
  }
  return bindProjectFile(file, sources);
}
