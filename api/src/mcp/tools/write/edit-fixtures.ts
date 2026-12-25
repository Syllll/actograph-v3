import {
  ReadingTypeEnum,
  validateProtocolStructure,
  validateReadings,
  type IReading,
} from '@actograph/core';
import type { McpContext } from '../../contracts/context';
import type { ChronicleSeed, Era, McpHarness } from '../../test/mcp-harness';
import { category } from '../read/fixtures';
import { caller, problemsOf } from './fixtures';

const { START, STOP } = ReadingTypeEnum;
export const utc = (time: string) => `2026-12-14T${time}:00Z`;
export const at = (time: string) => `2026-12-14 ${time}`;

const END_ITEM = {
  type: 'observable',
  id: 'obs-fin',
  name: 'Fin · Tâche',
  meta: { role: 'stateEnd' },
};
const task = category('Tâche', 'continuous', ['Montage', 'Contrôle'], {
  meta: { explicitEnd: true },
});

/** 9 h à 12 h à Paris, saisie à la main. */
export const DAY: ChronicleSeed = {
  name: 'Poste 3',
  meta: { entryMode: 'manual', endRequired: true, timeZone: 'Europe/Paris' },
  items: [
    category('Posture', 'continuous', ['Debout', 'Assis', 'Penché']),
    { ...task, children: [...task.children, END_ITEM] },
    category('Événements', 'discrete', ['Appel', 'Alarme']),
  ],
  readings: [
    { type: START, name: 'Début', dateTime: utc('08:00') },
    { name: 'Debout', dateTime: utc('08:00') },
    { name: 'Montage', dateTime: utc('08:00') },
    { name: 'Appel', dateTime: utc('08:10'), description: 'chef' },
    { name: 'Assis', dateTime: utc('08:30') },
    { name: 'Appel', dateTime: utc('08:40') },
    { name: '# à revoir', dateTime: utc('08:45') },
    { name: 'Fin · Tâche', dateTime: utc('09:00') },
    { name: 'Penché', dateTime: utc('09:30') },
    { name: 'Alarme', dateTime: utc('10:00') },
    { name: 'Debout', dateTime: utc('10:30') },
    { type: STOP, name: 'Fin', dateTime: utc('11:00') },
  ],
};

/** Outils communs aux suites de `edit_readings`, `edit_protocol` et `edit_chronicle`. */
export interface StoredChronicle {
  name: string;
  description: string | null;
  mode: string | null;
  videoPath: string | null;
  meta: Record<string, any> | null;
  items: any[];
  readings: Array<{
    id: number;
    type: string;
    name: string | null;
    description: string | null;
    at: string;
    sortOrder: number | null;
    tempId: string | null;
  }>;
}

const json = (value: unknown) =>
  typeof value === 'string' ? JSON.parse(value) : value;

export function editing(h: McpHarness, ctx: () => McpContext) {
  const call = caller(h, ctx);

  /** Tout le contenu, identifiants et rangs compris. */
  const stored = async (id: number): Promise<StoredChronicle> => {
    const [row] = await h.db.query(
      `SELECT * FROM observations WHERE id = ${id}`,
    );
    const protocols = await h.db.query(
      `SELECT items FROM protocols WHERE "observationId" = ${id} AND "deletedAt" IS NULL`,
    );
    const readings = await h.db.query(
      `SELECT * FROM readings WHERE "observationId" = ${id} AND "deletedAt" IS NULL ORDER BY "dateTime", "sortOrder", id`,
    );
    return {
      name: row.name,
      description: row.description,
      mode: row.mode,
      videoPath: row.videoPath,
      meta: json(row.meta),
      items: json(protocols[0]?.items ?? '[]'),
      readings: readings.map((reading: any) => ({
        id: reading.id,
        type: reading.type,
        name: reading.name,
        description: reading.description,
        at: toIso(reading.dateTime),
        sortOrder: reading.sortOrder,
        tempId: reading.tempId,
      })),
    };
  };

  /** Toutes les lignes de toutes les tables, sauf les tickets émis. */
  const everything = async () => {
    const tables: Record<string, unknown[]> = {};
    for (const { tableName } of h.db.entityMetadatas) {
      if (tableName === 'mcp_confirmations') continue;
      const rows = await h.db.query(`SELECT * FROM "${tableName}"`);
      tables[tableName] = rows
        .map((row: unknown) => JSON.stringify(row))
        .sort();
    }
    return tables;
  };

  const timeline = async (id: number) =>
    (await stored(id)).readings.map(
      ({ at, name }) => `${at.slice(11, 16)} ${name}`,
    );

  /**
   * Un essai, qui n'écrit rien et annonce le même résultat, puis l'écriture. Le
   * contenu obtenu doit être valable pour `@actograph/core`.
   */
  const edit = async (
    tool: string,
    id: number,
    args: Record<string, unknown>,
    options: { era?: Era } = {},
  ) => {
    const input = { chronicleId: `desk-${id}`, ...args };
    const before = await everything();
    const trial = await call(tool, { ...input, dryRun: true }, options);
    expect(await everything()).toEqual(before);
    expect(trial.error).toBeUndefined();
    expect(trial.status).toBe('dry_run');
    const answer = await call(tool, input, options);
    expect(answer.error).toBeUndefined();
    expect(answer.status).toBe('done');
    const { contentHash, interventionId, ...written } = answer;
    const report = structuredClone(written);
    // Tirés au sort à chaque fois : absents d'un essai.
    delete report.annotations?.addedIds;
    const { message, ...announced } = trial;
    expect({ ...report, status: '', id: '' }).toEqual({
      ...announced,
      status: '',
      id: '',
    });
    expect(message).toMatch(/Nothing was written/);
    expect(contentHash).toMatch(/^[0-9a-f]{64}$/);
    expect(interventionId).toMatch(/^desk-i\d+$/);
    const after = await stored(id);
    expect(validateProtocolStructure(after.items).errors).toEqual([]);
    const readings = after.readings.map(
      ({ at, ...row }) => ({ ...row, dateTime: new Date(at) } as IReading),
    );
    // Une chronique vide n'a ni Début ni Fin.
    if (readings.length) {
      expect(validateReadings(readings).errors).toEqual([]);
    }
    return answer;
  };

  /** Comme `edit`, puis l'annulation, qui rend exactement l'état d'avant. */
  const editAndUndo = async (
    tool: string,
    id: number,
    args: Record<string, unknown>,
    options: { era?: Era } = {},
  ) => {
    const before = await stored(id);
    const hash = async () =>
      (await call('get_chronicle', { id: `desk-${id}` })).contentHash;
    const hashBefore = await hash();
    const answer = await edit(tool, id, args, options);
    const after = await stored(id);
    expect(await hash()).toBe(answer.contentHash);
    const undone = await call('undo', { chronicleId: `desk-${id}` });
    expect(undone.error).toBeUndefined();
    expect(await stored(id)).toEqual(before);
    expect(await hash()).toBe(hashBefore);
    return { answer, before, after };
  };

  /** Refus : aucune ligne n'a changé, et les défauts sont rendus. */
  const refuse = async (
    tool: string,
    id: number,
    args: Record<string, unknown>,
  ): Promise<any> => {
    const before = await everything();
    const answer = await call(tool, { chronicleId: `desk-${id}`, ...args });
    expect(answer.error).toBeDefined();
    expect(await everything()).toEqual(before);
    return answer.error;
  };
  const refusals = async (
    tool: string,
    id: number,
    args: Record<string, unknown>,
  ) => problemsOf({ error: await refuse(tool, id, args) });

  /** Une demande de confirmation, sans rien d'écrit ; rend le ticket. */
  const asksToConfirm = async (
    tool: string,
    id: number,
    args: Record<string, unknown>,
  ): Promise<string> => {
    const before = await everything();
    const answer = await call(tool, { chronicleId: `desk-${id}`, ...args });
    expect(answer.status).toBe('confirmation_required');
    expect(await everything()).toEqual(before);
    return answer.confirmationTicket;
  };

  return {
    call,
    stored,
    everything,
    timeline,
    edit,
    editAndUndo,
    refuse,
    refusals,
    asksToConfirm,
  };
}

/** SQLite rend un texte sans fuseau, PostgreSQL une date. */
const toIso = (value: string | Date) =>
  (typeof value === 'string' && !/[Z+]/.test(value)
    ? new Date(`${value.replace(' ', 'T')}Z`)
    : new Date(value)
  ).toISOString();
