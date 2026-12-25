import { execFileSync } from 'child_process';
import {
  buildMcpClientBlocks,
  MCP_SERVER_NAME,
  quoteArgument,
  type McpClientTarget,
  type McpShell,
} from './mcp-client-config';

const linux: McpClientTarget = {
  command: '/home/zoé/Mes applis/ActoGraph.AppImage',
  bridgePath: "/home/zoé/.config/Acto d'été/mcp/actograph-mcp-bridge.cjs",
  endpointFile: '/home/zoé/.config/ActoGraph/mcp-endpoint.json',
  key: 'agk_abc-DEF_123',
  platform: 'linux',
};
const windows: McpClientTarget = {
  command: 'C:\\Program Files\\ActoGraph\\ActoGraph.exe',
  bridgePath: 'C:\\Users\\Zoe\\AppData\\Roaming\\ActoGraph\\mcp\\actograph-mcp-bridge.cjs',
  endpointFile: 'C:\\Users\\Jean Paul\\AppData\\Roaming\\ActoGraph\\mcp-endpoint.json',
  key: 'agk_abc',
  platform: 'win32',
};
const find = (target: McpClientTarget, id: string) =>
  buildMcpClientBlocks(target).find((block) => block.id === id)!;
const text = (target: McpClientTarget, id: string) => {
  const block = find(target, id);
  return 'text' in block ? block.text : '';
};
const commands = (target: McpClientTarget) => {
  const block = find(target, 'claude-code');
  return block.language === 'shell' ? block.commands : [];
};

it.each([linux, windows])('gives JSON that reads back to the exact paths ($platform)', (target) => {
  const server = {
    command: target.command,
    args: [target.bridgePath],
    env: {
      ELECTRON_RUN_AS_NODE: '1',
      ACTOGRAPH_MCP_KEY: target.key,
      ACTOGRAPH_MCP_ENDPOINT_FILE: target.endpointFile,
    },
  };
  for (const id of ['claude-desktop', 'cursor']) {
    expect(JSON.parse(text(target, id))).toEqual({ mcpServers: { [MCP_SERVER_NAME]: server } });
  }
  expect(JSON.parse(text(target, 'vscode'))).toEqual({
    servers: { [MCP_SERVER_NAME]: { type: 'stdio', ...server } },
  });
});

it.each([linux, windows])('gives any other application the raw values, unquoted ($platform)', (target) => {
  expect(find(target, 'other')).toEqual({
    id: 'other',
    language: 'fields',
    fields: [
      { name: 'command', value: target.command },
      { name: 'argument', value: target.bridgePath },
      { name: 'ELECTRON_RUN_AS_NODE', value: '1' },
      { name: 'ACTOGRAPH_MCP_KEY', value: target.key },
      { name: 'ACTOGRAPH_MCP_ENDPOINT_FILE', value: target.endpointFile },
    ],
  });
});

it('gives macOS and Linux one command', () => {
  expect(commands(linux)).toEqual([{
    shell: 'posix',
    text: 'claude mcp add actograph-bureau --scope user --env ELECTRON_RUN_AS_NODE=1'
      + ' --env ACTOGRAPH_MCP_KEY=agk_abc-DEF_123'
      + " --env 'ACTOGRAPH_MCP_ENDPOINT_FILE=/home/zoé/.config/ActoGraph/mcp-endpoint.json'"
      + " -- '/home/zoé/Mes applis/ActoGraph.AppImage'"
      + " '/home/zoé/.config/Acto d'\\''été/mcp/actograph-mcp-bridge.cjs'",
  }]);
});

it('gives Windows one command for PowerShell and one for the command prompt', () => {
  const endpoint = 'ACTOGRAPH_MCP_ENDPOINT_FILE=C:\\Users\\Jean Paul\\AppData\\Roaming\\ActoGraph\\mcp-endpoint.json';
  const bridge = 'C:\\Users\\Zoe\\AppData\\Roaming\\ActoGraph\\mcp\\actograph-mcp-bridge.cjs';
  const start = 'claude mcp add actograph-bureau --scope user --env ';
  expect(commands(windows)).toEqual([
    {
      shell: 'powershell',
      // `--` nu serait retiré avant `claude.ps1`.
      text: `${start}ELECTRON_RUN_AS_NODE=1 --env ACTOGRAPH_MCP_KEY=agk_abc --env '${endpoint}'`
        + ` '--' 'C:\\Program Files\\ActoGraph\\ActoGraph.exe' ${bridge}`,
    },
    {
      shell: 'cmd',
      text: `${start}"ELECTRON_RUN_AS_NODE=1" --env "ACTOGRAPH_MCP_KEY=agk_abc" --env "${endpoint}"`
        + ` -- "C:\\Program Files\\ActoGraph\\ActoGraph.exe" ${bridge}`,
    },
  ]);
});

/** Ce qu'une chaîne entre apostrophes vaut pour PowerShell ; lève si elle se ferme avant la fin. */
function readPowershell(text: string): string {
  if (!text.startsWith("'")) {
    if (!/^[\w:./\\=+-]+$/.test(text)) throw new Error(`Open to PowerShell: ${text}`);
    return text;
  }
  const quote = /['\u2018-\u201b]/;
  let value = '';
  let index = 1;
  for (; index < text.length; index += 1) {
    if (quote.test(text[index])) {
      if (!quote.test(text[index + 1] ?? '')) break;
      index += 1;
    }
    value += text[index];
  }
  if (index !== text.length - 1) throw new Error(`Closed too early: ${text}`);
  return value;
}

/**
 * Invite de commandes, dans son ordre : `%NOM%`, puis `^` et les séparateurs
 * hors guillemets, puis le découpage que fait le programme lancé.
 */
function readCmd(text: string): string[] {
  const variables: Record<string, string> = { APPDATA: 'EXPANDED', PATH: 'EXPANDED' };
  const expanded = text.replace(/%([^%]+)%/g, (all, name: string) => variables[name.toUpperCase()] ?? all);
  let line = '';
  let quoted = false;
  for (let index = 0; index < expanded.length; index += 1) {
    const char = expanded[index];
    if (!quoted && char === '^') {
      index += 1;
      line += expanded[index];
      continue;
    }
    if (char === '"') quoted = !quoted;
    else if (!quoted && /[&|<>();,]/.test(char)) throw new Error(`Open to cmd: ${text}`);
    line += char;
  }
  const args: string[] = [];
  let current = '';
  let inside = false;
  for (const [, slashes, end] of line.matchAll(/(\\*)([^\\]|$)/g)) {
    if (end === '"') {
      current += '\\'.repeat(Math.floor(slashes.length / 2));
      if (slashes.length % 2) current += '"';
      else inside = !inside;
    } else if (end === ' ' && !inside) {
      args.push(current + slashes);
      current = '';
    } else current += slashes + end;
  }
  return [...args, current];
}

describe.each([
  ['spaces', 'C:\\Mes applis\\a b'],
  ['an apostrophe', "/home/l'été/x"],
  ['a typographic apostrophe', 'C:\\l’été\\x'],
  ['a double quote', '/home/a"b/x\\"y'],
  ['a variable', '/home/$HOME/${PATH}/$(whoami)'],
  ['a backtick', '/home/`id`/x`n'],
  ['percent signs', 'C:\\%APPDATA%\\100%\\%PATH%\\'],
  ['separators', 'C:\\a&calc;b|c,d(e)<f>^g!h!'],
  ['no space but an ampersand', 'C:\\a&calc'],
  ['accents', 'C:\\Zoé\\日本\\ñ'],
  ['a trailing backslash', 'C:\\Mes applis\\'],
  ['nothing', ''],
])('a value with %s', (_, value) => {
  it('reaches the program unchanged through a real POSIX shell', () => {
    const quoted = quoteArgument(value, 'posix');
    const script = `printf '%s|' ${quoted} end`;
    expect(execFileSync('/bin/sh', ['-c', script], { encoding: 'utf8' })).toBe(`${value}|end|`);
  });

  it('is inert for PowerShell', () => {
    expect(readPowershell(quoteArgument(value, 'powershell'))).toBe(value);
  });

  it('is inert for the command prompt', () => {
    expect(readCmd(`${quoteArgument(value, 'cmd')} end`)).toEqual([value, 'end']);
  });
});

it.each<McpShell>(['posix', 'powershell', 'cmd'])('leaves a plain path as it is (%s)', (shell) => {
  expect(quoteArgument('/opt/ActoGraph/a-b_c.cjs', shell)).toBe('/opt/ActoGraph/a-b_c.cjs');
});
