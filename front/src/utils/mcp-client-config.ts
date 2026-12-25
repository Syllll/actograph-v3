/** Configuration à coller dans un client d'IA pour joindre ActoGraph (bureau). */

export const MCP_SERVER_NAME = 'actograph-bureau';

export interface McpClientTarget {
  /** Exécutable d'ActoGraph, lancé en mode Node. */
  command: string;
  bridgePath: string;
  endpointFile: string;
  /** Clé, ou texte qui la remplace tant qu'elle n'est pas connue. */
  key: string;
  /** `process.platform` du poste. */
  platform: string;
}

export type McpClientId = 'claude-desktop' | 'claude-code' | 'cursor' | 'vscode' | 'other';

export type McpClientBlock =
  | {
    id: Exclude<McpClientId, 'other'>;
    label: string;
    language: 'json' | 'shell';
    text: string;
  }
  /** Toute autre application MCP : valeurs brutes, à recopier champ par champ. */
  | {
    id: 'other';
    language: 'fields';
    fields: { name: string; value: string }[];
  };

const environment = ({ key, endpointFile }: McpClientTarget) => ({
  ELECTRON_RUN_AS_NODE: '1',
  ACTOGRAPH_MCP_KEY: key,
  ACTOGRAPH_MCP_ENDPOINT_FILE: endpointFile,
});

/**
 * Un argument de ligne de commande. Windows : guillemets doubles, compris par
 * PowerShell comme par l'invite de commandes ; un chemin ne peut en contenir.
 */
export function quoteArgument(value: string, platform: string): string {
  if (platform === 'win32') {
    return /^[\w@:.,/\\=+-]+$/.test(value) ? value : `"${value}"`;
  }
  return /^[\w@%:.,/=+-]+$/.test(value) ? value : `'${value.replace(/'/g, "'\\''")}'`;
}

export function buildMcpClientBlocks(target: McpClientTarget): McpClientBlock[] {
  const env = environment(target);
  const server = { command: target.command, args: [target.bridgePath], env };
  const json = (value: unknown) => JSON.stringify(value, null, 2);
  const servers = json({ mcpServers: { [MCP_SERVER_NAME]: server } });
  const quote = (value: string) => quoteArgument(value, target.platform);
  const shell = [
    // Le nom d'abord : `--env` accepte plusieurs valeurs et l'avalerait.
    'claude', 'mcp', 'add', MCP_SERVER_NAME, '--scope', 'user',
    ...Object.entries(env).flatMap(([name, value]) => ['--env', quote(`${name}=${value}`)]),
    '--', quote(target.command), quote(target.bridgePath),
  ].join(' ');
  return [
    { id: 'claude-desktop', label: 'Claude Desktop', language: 'json', text: servers },
    { id: 'claude-code', label: 'Claude Code', language: 'shell', text: shell },
    { id: 'cursor', label: 'Cursor', language: 'json', text: servers },
    {
      id: 'vscode',
      label: 'VS Code',
      language: 'json',
      text: json({ servers: { [MCP_SERVER_NAME]: { type: 'stdio', ...server } } }),
    },
    {
      id: 'other',
      language: 'fields',
      fields: [
        { name: 'command', value: target.command },
        { name: 'argument', value: target.bridgePath },
        ...Object.entries(env).map(([name, value]) => ({ name, value })),
      ],
    },
  ];
}
