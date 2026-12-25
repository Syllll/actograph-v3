/**
 * Banc d'essai de la porte bureau, au-dessus de `test/mcp-harness.ts` : Alice y
 * est l'utilisateur local du poste, Bob un autre compte de la même base.
 *
 * À importer en premier : il passe jest en mode bureau et range les fichiers de
 * données et de configuration dans un dossier jetable. `h.rpc` du banc commun
 * vise son propre serveur ; ici les demandes passent par la vraie écoute.
 */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export const folder = mkdtempSync(join(tmpdir(), 'actograph-mcp-'));
process.env.DEV_ELECTRON = '1';
process.env.DB_NAME = join(folder, 'actograph.sqlite');
// Dossier d'`access.json`, selon le système (`config/path.ts`).
process.env.XDG_CONFIG_HOME = folder;
process.env.APPDATA = folder;
process.env.HOME = folder;
delete process.env.PROD;
delete process.env.MCP_ENTITLEMENT;
delete process.env.ACTOGRAPH_MCP_DEV;

import { UserJwt } from '@auth-jwt/entities/user-jwt.entity';
import {
  DateModeEnum,
  License,
  LicenseTypeEnum,
} from '@core/security/entities/license.entity';
import { User } from '@users/entities/user.entity';
import { getConfigPath } from 'config/path';
import { McpSettingsService } from '../settings/settings.service';
import { Era, McpHarness, startMcpHarness } from '../test/mcp-harness';
import { DesktopDoor } from './desktop-door';
import { localUsername } from './local-user';

export const endpointFile = join(folder, 'mcp-endpoint.json');

export interface DesktopHarness extends McpHarness {
  door: DesktopDoor;
  settings: McpSettingsService;
}

export async function startDesktopHarness(): Promise<DesktopHarness> {
  const h = await startMcpHarness();
  const jwt = await h.db.manager.save(
    h.db.manager.create(UserJwt, {
      username: localUsername(),
      password: 'unused',
      activated: true,
    }),
  );
  await h.db.manager.update(User, { id: h.users.alice }, { userJwt: jwt });
  return {
    ...h,
    door: h.module.get(DesktopDoor),
    settings: h.module.get(McpSettingsService),
  };
}

export async function stopDesktopHarness(
  h: DesktopHarness | undefined,
): Promise<void> {
  await h?.stop();
  rmSync(folder, { recursive: true, force: true });
}

/** Ce que l'application écrit quand la personne choisit son accès. */
export async function chooseAccess(
  type: 'student' | 'license' | null,
): Promise<void> {
  const file = join(await getConfigPath(), 'access.json');
  rmSync(file, { force: true });
  if (type) writeFileSync(file, JSON.stringify({ type, key: 'K' }));
}

export function addLicense(
  h: McpHarness,
  overrides: Partial<License> = {},
): Promise<License> {
  return h.db.manager.save(
    h.db.manager.create(License, {
      type: LicenseTypeEnum.Ultimate,
      dateMode: DateModeEnum.Date,
      startDate: new Date('2020-01-01'),
      endDate: new Date(Date.now() + 30 * 86_400_000),
      hasTimeLimit: true,
      actographWebsiteId: 1,
      enabled: true,
      user: { id: h.users.alice },
      ...overrides,
    }),
  );
}

let id = 0;

/** Message JSON-RPC tel qu'un client de cette version du protocole l'écrit. */
export function message(
  method: string,
  params: Record<string, unknown>,
  era: Era,
) {
  const _meta = {
    'io.modelcontextprotocol/protocolVersion': era,
    'io.modelcontextprotocol/clientInfo': { name: 'test', version: '1' },
    'io.modelcontextprotocol/clientCapabilities': {},
  };
  return {
    jsonrpc: '2.0',
    id: ++id,
    method,
    params: era === '2026-07-28' ? { ...params, _meta } : params,
  };
}

/** Appel direct de la porte, comme le ferait le pont. */
export async function callDoor(
  port: number,
  key: string | undefined,
  {
    name = 'list_chronicles',
    args = {},
    era = '2026-07-28' as Era,
    headers = {} as Record<string, string>,
  } = {},
): Promise<{ status: number; body: any }> {
  const modern = era === '2026-07-28';
  const response = await fetch(`http://127.0.0.1:${port}/mcp`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
      'mcp-protocol-version': era,
      ...(modern && { 'mcp-method': 'tools/call', 'mcp-name': name }),
      ...(key && { authorization: `Bearer ${key}` }),
      ...headers,
    },
    body: JSON.stringify(message('tools/call', { name, arguments: args }, era)),
  });
  return { status: response.status, body: await response.json() };
}
