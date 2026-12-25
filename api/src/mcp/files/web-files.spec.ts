import { toUserId } from '../contracts/context';
import { McpFile } from '../db/entities/mcp-file.entity';
import { McpSettings } from '../db/entities/mcp-settings.entity';
import { Session, startWebDoor, WebDoorHarness } from '../web/web-harness';
import { FILE_LIMITS, WebFiles } from './web-files.service';

jest.setTimeout(60_000);

describe('files of the web door', () => {
  let s: WebDoorHarness;
  let files: WebFiles;
  let alice: Session;
  let bob: Session;
  let aliceToken: string;
  const limits = { ...FILE_LIMITS };
  beforeAll(async () => {
    s = await startWebDoor();
    files = s.module.get(WebFiles);
    alice = await s.signIn(7001);
    bob = await s.signIn(7002);
    await s.enable(alice);
    await s.enable(bob);
    aliceToken = (await s.connect(alice)).access_token;
  });
  afterEach(async () => {
    Object.assign(FILE_LIMITS, limits);
    await s.db.manager.clear(McpFile);
  });
  afterAll(() => s?.stop());

  const contextOf = async ({ userId }: Session) => ({
    userId: toUserId(userId),
    door: 'web' as const,
    clientId: 'test',
    clientName: 'Test',
    epoch: (await s.db.manager.findOneByOrFail(McpSettings, { userId })).epoch,
    access: 'professional' as const,
    canElicit: false,
  });
  const store = async (owner: Session, text = 'contenu', name = 'a.csv') =>
    files.store(await contextOf(owner), {
      name,
      mime: 'text/csv',
      content: Buffer.from(text),
    });
  const get = (session: Session, id: string) =>
    s.asUser(session, 'GET', `/mcp-admin/files/${id}`);

  it('gives a link that only its owner can use', async () => {
    const created = await s.json(
      s.mcp(aliceToken, 'create_chronicle', {
        name: 'Réunion ’élargie’ du 3 décembre',
        mode: 'calendar',
        timeZone: 'Europe/Paris',
        protocol: [
          {
            category: 'Posture',
            kind: 'state',
            observables: ['Debout', 'Assis'],
          },
        ],
        readings: Array.from({ length: 1_200 }, (_, index) => ({
          time: new Date(Date.UTC(2026, 11, 3, 8) + index * 5_000)
            .toISOString()
            .slice(0, 19)
            .replace('T', ' '),
          observable: index % 2 ? 'Assis' : 'Debout',
        })),
      }),
    );
    const { id } = created.result.structuredContent;
    const answer = await s.json(
      s.mcp(aliceToken, 'export_chronicle', { id, format: 'jchronic' }),
    );
    const result = answer.result.structuredContent;
    expect(result).toMatchObject({
      delivery: 'link',
      mimeType: 'application/json',
      instruction: expect.stringContaining('"url"'),
    });
    expect(result).not.toHaveProperty('content');
    expect(result.expiresAt).toBeGreaterThan(Date.now() + 59 * 60_000);
    const [, fileId] =
      /^http:\/\/127\.0\.0\.1:\d+\/#\/ai-file\/([A-Za-z0-9_-]{22,})$/.exec(
        result.url,
      ) ?? [];

    const response = await get(alice, fileId);
    expect(response.status).toBe(200);
    const headers = Object.fromEntries(response.headers);
    expect(headers).toMatchObject({
      'content-type': 'application/json; charset=utf-8',
      'x-content-type-options': 'nosniff',
      'cache-control': 'no-store',
    });
    const disposition = headers['content-disposition'];
    expect(disposition).toMatch(/^attachment; /);
    expect(decodeURIComponent(disposition.split("UTF-8''")[1])).toBe(
      result.fileName,
    );
    expect(result.fileName).toMatch(/^Réunion ’élargie’ du 3 décembre_/);
    const text = await response.text();
    expect(Buffer.byteLength(text)).toBe(result.bytes);
    expect(JSON.parse(text).readings.length).toBeGreaterThan(1_199);

    // Même réponse, au caractère près, pour tout ce qu'on ne peut pas ouvrir.
    const refusals = [];
    for (const response of [
      await get(bob, fileId),
      await get(bob, 'x'.repeat(32)),
      await get(alice, 'x'.repeat(32)),
      await get(alice, '1'),
    ]) {
      expect(response.status).toBe(404);
      refusals.push(await response.text());
    }
    expect(new Set(refusals).size).toBe(1);
    expect((await s.call(`/mcp-admin/files/${fileId}`, {})).status).toBe(401);
  });

  it('serves an SVG as a download, never as a page', async () => {
    const { id } = await files.store(await contextOf(alice), {
      name: 'g.svg',
      mime: 'image/svg+xml',
      content: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'),
    });
    const { headers } = await get(alice, id);
    expect(headers.get('content-type')).toBe('image/svg+xml');
    expect(headers.get('content-disposition')).toMatch(/^attachment/);
    expect(headers.get('content-security-policy')).toContain('sandbox');
  });

  it('forgets a file after one hour, and erases it', async () => {
    const { id } = await store(alice);
    const { id: kept } = await store(bob);
    await s.db.manager.update(McpFile, { id }, { expiresAt: Date.now() - 1 });
    expect((await get(alice, id)).status).toBe(404);
    // Le passage horaire efface pour tous les comptes.
    await files.purge();
    expect(await s.db.manager.find(McpFile, { select: ['id'] })).toEqual([
      { id: kept },
    ]);
    // Une remise efface aussi les périmés au passage.
    await s.db.manager.update(McpFile, { id: kept }, { expiresAt: 1 });
    await store(alice);
    expect(await s.db.manager.countBy(McpFile, { id: kept })).toBe(0);
  });

  it('limits the number and the size of files, per account', async () => {
    FILE_LIMITS.maxFiles = 3;
    const sent = await Promise.allSettled(
      Array.from({ length: 6 }, () => store(alice)),
    );
    expect(sent.filter(({ status }) => status === 'fulfilled')).toHaveLength(3);
    await expect(store(alice)).rejects.toMatchObject({
      code: 'FILE_LIMIT_REACHED',
      message: expect.stringContaining('60 minutes'),
    });
    await store(bob);
    // Un fichier périmé rend sa place.
    const [first] = await s.db.manager.findBy(McpFile, {
      userId: alice.userId,
    });
    await s.db.manager.update(McpFile, { id: first.id }, { expiresAt: 1 });
    await store(alice);

    FILE_LIMITS.maxFiles = 20;
    FILE_LIMITS.maxBytes = 30;
    await expect(store(alice, 'x'.repeat(20))).rejects.toMatchObject({
      code: 'FILE_LIMIT_REACHED',
    });
    await expect(store(alice, 'x'.repeat(31))).rejects.toMatchObject({
      message: expect.stringContaining('too large'),
    });
  });

  it('stores nothing once the user has turned the access off', async () => {
    const ctx = { ...(await contextOf(alice)), epoch: 999 };
    await expect(
      files.store(ctx, {
        name: 'a',
        mime: 'text/csv',
        content: Buffer.from(''),
      }),
    ).rejects.toMatchObject({ code: 'MCP_DISABLED' });
  });

  it('erases the content with the account', async () => {
    await store(alice, 'SECRET-ALICE');
    await store(bob);
    // Dernier essai : le compte de Bob disparaît, sans ses autres données.
    await s.db.query(`DELETE FROM mcp_files WHERE "userId" = ${alice.userId}`);
    const user = await s.db.query(
      `INSERT INTO users (firstname) VALUES ('Carol') RETURNING id`,
    );
    const userId = Number(user[0].id);
    await s.db.manager.insert(McpFile, {
      id: 'c'.repeat(32),
      userId,
      name: 'x',
      mime: 'text/csv',
      bytes: 'U0VDUkVU',
      size: 6,
      expiresAt: Date.now() + 60_000,
    });
    await s.db.query(`DELETE FROM users WHERE id = ${userId}`);
    expect(await s.db.manager.countBy(McpFile, { userId })).toBe(0);
    expect(await s.db.manager.countBy(McpFile, { userId: bob.userId })).toBe(1);
  });
});
