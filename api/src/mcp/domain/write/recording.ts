import {
  getChronicleTypeDefinition,
  isRecordingActiveFromReadings,
  ObservationModeEnum,
  type IReading,
} from '@actograph/core';
import { Reading } from '@core/observations/entities/reading.entity';
import { EntityManager } from 'typeorm';
import { McpToolError } from '../../contracts/errors';
import { LIVE_RECORDING_MS } from './limits';
import { chronicleHash, LoadedChronicle } from './snapshot-codec';

/**
 * Refuse d'écrire sous un enregistrement en cours. Une chronique en direct
 * laissée sans Fin reste modifiable : sinon l'IA ne pourrait jamais la clore.
 *
 * `lastHash` : empreinte laissée par la dernière intervention. Si rien n'a
 * bougé depuis, les relevés récents viennent de l'IA et non d'un observateur.
 */
export async function assertNotRecording(
  manager: EntityManager,
  chronicle: LoadedChronicle,
  lastHash: string | null | undefined,
): Promise<void> {
  const { chronicleType, readings, mode, name } = chronicle;
  if (getChronicleTypeDefinition(chronicleType).entry !== 'live') return;
  if (!isRecordingActiveFromReadings(readings as unknown as IReading[])) return;
  if (lastHash && lastHash === chronicleHash(chronicle)) return;

  // En mode chronomètre, l'heure d'un relevé est une durée : seule sa date
  // d'écriture dit s'il est récent.
  const last =
    mode === ObservationModeEnum.Chronometer
      ? await lastWrittenAt(manager, chronicle.id)
      : new Date(readings[readings.length - 1].dateTime).getTime();
  if (Math.abs(Date.now() - last) >= LIVE_RECORDING_MS) return;
  throw new McpToolError(
    'RECORDING_IN_PROGRESS',
    `The user is recording this chronicle right now. Nothing was changed. Wait until the user has stopped the recording, or until no reading has been added for ${
      LIVE_RECORDING_MS / 60_000
    } minutes, then call again.`,
    { chronicleName: name },
  );
}

async function lastWrittenAt(
  manager: EntityManager,
  chronicleId: number,
): Promise<number> {
  const reading = await manager
    .createQueryBuilder(Reading, 'reading')
    .where('reading."observationId" = :chronicleId', { chronicleId })
    .orderBy('reading.createdAt', 'DESC')
    .limit(1)
    .getOne();
  return reading?.createdAt.getTime() ?? 0;
}
