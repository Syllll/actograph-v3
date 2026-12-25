import { buildMcpClientBlocks, MCP_SERVER_NAME, quoteArgument, type McpClientTarget } from './mcp-client-config';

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

it('quotes a shell command for macOS and Linux', () => {
  expect(text(linux, 'claude-code')).toBe(
    'claude mcp add actograph-bureau --scope user --env ELECTRON_RUN_AS_NODE=1'
    + ' --env ACTOGRAPH_MCP_KEY=agk_abc-DEF_123'
    + " --env 'ACTOGRAPH_MCP_ENDPOINT_FILE=/home/zoé/.config/ActoGraph/mcp-endpoint.json'"
    + " -- '/home/zoé/Mes applis/ActoGraph.AppImage'"
    + " '/home/zoé/.config/Acto d'\\''été/mcp/actograph-mcp-bridge.cjs'",
  );
});

it('quotes a command for Windows without touching backslashes', () => {
  expect(text(windows, 'claude-code')).toBe(
    'claude mcp add actograph-bureau --scope user --env ELECTRON_RUN_AS_NODE=1'
    + ' --env ACTOGRAPH_MCP_KEY=agk_abc'
    + ' --env "ACTOGRAPH_MCP_ENDPOINT_FILE=C:\\Users\\Jean Paul\\AppData\\Roaming\\ActoGraph\\mcp-endpoint.json"'
    + ' -- "C:\\Program Files\\ActoGraph\\ActoGraph.exe"'
    + ' C:\\Users\\Zoe\\AppData\\Roaming\\ActoGraph\\mcp\\actograph-mcp-bridge.cjs',
  );
});

it.each(['$(whoami)', 'a;b', 'a&b', '`id`', 'a b', ''])('never leaves %p open to the shell', (value) => {
  expect(quoteArgument(value, 'darwin')).toBe(`'${value}'`);
  expect(quoteArgument(value, 'win32')).toBe(`"${value}"`);
});
