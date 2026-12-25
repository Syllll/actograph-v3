import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { McpHarness, startMcpHarness } from '../test/mcp-harness';
import { caller, LARGE, TYPICAL } from '../tools/read/fixtures';

jest.setTimeout(30_000);

describe('files of the desktop door', () => {
  let h: McpHarness;
  let run: ReturnType<typeof caller>;
  let root: string;
  let folder: string;
  let large: string;
  const saved = process.env.ACTOGRAPH_MCP_EXPORT_DIR;
  beforeAll(async () => {
    h = await startMcpHarness();
    run = caller(h, 'export_chronicle');
    large = `desk-${await h.addChronicle('alice', LARGE)}`;
  });
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'mcp-files-'));
    folder = join(root, 'Actograph', 'IA');
    process.env.ACTOGRAPH_MCP_EXPORT_DIR = folder;
  });
  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
    if (saved === undefined) delete process.env.ACTOGRAPH_MCP_EXPORT_DIR;
    else process.env.ACTOGRAPH_MCP_EXPORT_DIR = saved;
  });
  afterAll(() => h?.stop());
  const jchronic = (id = large) => run({ id, format: 'jchronic' });

  it('saves what does not fit, and gives its path', async () => {
    const result = await jchronic();
    expect(result).toEqual({
      id: large,
      format: 'jchronic',
      delivery: 'file',
      path: expect.stringMatching(
        /Longue_\d{4}-\d\d-\d\d_\d\d-\d\d-\d\d\.jchronic$/,
      ),
      fileName: basename(result.path),
      mimeType: 'application/json',
      bytes: expect.any(Number),
      instruction: expect.stringContaining('"path"'),
      source: 'desktop',
    });
    const written = readFileSync(result.path, 'utf8');
    expect(Buffer.byteLength(written)).toBe(result.bytes);
    expect(JSON.parse(written).readings).toHaveLength(5_000);

    const table = await run({ id: large, format: 'readings_table' });
    expect(table.fileName).toMatch(/_readings\.csv$/);
    // Le repère d'encodage des tableurs est gardé.
    expect(readFileSync(table.path, 'utf8')).toMatch(/^\ufeff/);
  });

  it('leaves small documents in the answer, with their accents', async () => {
    const id = `desk-${await h.addChronicle('alice', {
      ...TYPICAL,
      name: 'Réunion du 3 décembre',
    })}`;
    expect(await run({ id, format: 'readings_table' })).toMatchObject({
      delivery: 'inline',
      fileName: expect.stringMatching(
        /^Réunion du 3 décembre_\d{4}-\d\d-\d\d_readings\.csv$/,
      ),
    });
    expect(existsSync(folder)).toBe(false);
  });

  it('never overwrites a file', async () => {
    const now = jest
      .spyOn(Date, 'now')
      .mockReturnValue(Date.parse('2026-12-25T10:00:00Z'));
    try {
      const paths = [];
      for (let n = 0; n < 3; n++) paths.push((await jchronic()).path);
      expect(new Set(paths).size).toBe(3);
      expect(readdirSync(folder)).toHaveLength(3);
    } finally {
      now.mockRestore();
    }
  });

  it.each([
    '../../../outside',
    'CON',
    'x'.repeat(300),
    '😀'.repeat(300),
    'photo\u202egnp.exe',
    '/etc/cron.d/x',
  ])('keeps a hostile name inside the folder: %j', async (name) => {
    const id = `desk-${await h.addChronicle('alice', { ...LARGE, name })}`;
    const { path, delivery } = await jchronic(id);
    expect(delivery).toBe('file');
    expect(dirname(path)).toBe(folder);
    expect(existsSync(path)).toBe(true);
    expect(readdirSync(root)).toEqual(['Actograph']);
  });

  const quietly = async (work: () => Promise<any>) => {
    const log = jest.spyOn(console, 'error').mockImplementation();
    try {
      return await work();
    } finally {
      log.mockRestore();
    }
  };

  it('refuses as before when no folder can receive the file', async () => {
    const outside = join(root, 'outside');
    mkdirSync(outside);
    mkdirSync(join(root, 'Actograph'));
    writeFileSync(join(root, 'plain'), '');
    symlinkSync(outside, folder);
    const readOnly = join(root, 'read-only');
    mkdirSync(readOnly);
    chmodSync(readOnly, 0o500);
    for (const value of [
      '',
      'relative/folder',
      join(root, 'plain', 'IA'),
      // Le lien enverrait les fichiers ailleurs.
      folder,
      // Le droit d'écriture ne compte pas pour l'administrateur.
      ...(process.getuid?.() === 0 ? ['/sys/actograph'] : [readOnly]),
    ]) {
      process.env.ACTOGRAPH_MCP_EXPORT_DIR = value;
      expect((await quietly(() => jchronic())).error).toMatchObject({
        code: 'TOO_LARGE',
        message: expect.stringContaining('get_readings'),
      });
    }
    expect(readdirSync(outside)).toEqual([]);
  });
});
