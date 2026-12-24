import { promisify } from 'node:util';
import { gunzip, gzip } from 'node:zlib';
import {
  ChronicleSnapshotV1,
  contentHash,
  SnapshotReading,
} from '../../contracts/snapshot';
import type { OwnedChronicle } from '../owned-chronicles';

const compress = promisify(gzip);
const expand = promisify(gunzip);

/** Chronique chargée avec ses relevés. */
export type LoadedChronicle = OwnedChronicle & { readings: SnapshotReading[] };

/** `OwnedChronicle.readings` n'est présent que s'il a été demandé. */
export function withReadings(chronicle: OwnedChronicle): LoadedChronicle {
  if (!chronicle.readings) throw new Error('Chronicle loaded without readings');
  return chronicle as LoadedChronicle;
}

export function toSnapshot(chronicle: LoadedChronicle): ChronicleSnapshotV1 {
  const { name, description, mode, meta, type } = chronicle;
  return {
    version: 1,
    observation: { name, description, mode, meta, type },
    protocol: chronicle.protocol,
    activityGraph: chronicle.activityGraph,
    readings: chronicle.readings,
  };
}

/** Empreinte du contenu, réglages d'affichage exclus. */
export function chronicleHash(chronicle: LoadedChronicle): string {
  return contentHash(toSnapshot(chronicle));
}

/** gzip asynchrone : une grosse chronique ne fige pas les autres demandes. */
export async function pack(value: unknown): Promise<string> {
  return (await compress(JSON.stringify(value))).toString('base64');
}

export async function unpack<T>(text: string): Promise<T> {
  return JSON.parse((await expand(Buffer.from(text, 'base64'))).toString());
}
