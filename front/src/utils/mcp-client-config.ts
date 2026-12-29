/** Configuration à coller dans un client d'IA pour joindre ActoGraph (bureau). */

export const MCP_SERVER_NAME = 'actograph-bureau';
export const MCP_KEY_VARIABLE = 'ACTOGRAPH_MCP_KEY';

export interface McpClientTarget {
  /** Sous Windows, le pont a son propre exécutable Node hors de l’installation. */
  standalone?: boolean;
  command: string;
  bridgePath: string;
  endpointFile: string;
  /** Clé, ou texte qui la remplace tant qu'elle n'est pas connue. */
  key: string;
  /** `process.platform` du poste. */
  platform: string;
}

export type McpClientId = 'claude-desktop' | 'claude-code' | 'cursor' | 'vscode' | 'other';

export type McpShell = 'posix' | 'powershell' | 'cmd';

export type McpClientBlock =
  | {
    id: Exclude<McpClientId, 'other' | 'claude-code'>;
    label: string;
    language: 'json';
    text: string;
  }
  /** Une commande par terminal du poste : ils ne lisent pas les mêmes guillemets. */
  | {
    id: 'claude-code';
    label: string;
    language: 'shell';
    commands: { shell: McpShell; text: string }[];
  }
  /** Toute autre application MCP : valeurs brutes, à recopier champ par champ. */
  | {
    id: 'other';
    language: 'fields';
    fields: { name: string; value: string }[];
  };

const environment = ({ key, endpointFile, standalone }: McpClientTarget) => ({
  ...(!standalone && { ELECTRON_RUN_AS_NODE: '1' }),
  [MCP_KEY_VARIABLE]: key,
  ACTOGRAPH_MCP_ENDPOINT_FILE: endpointFile,
});

/** Un argument de ligne de commande, que le terminal rend tel quel. */
const QUOTE: Record<McpShell, (value: string) => string> = {
  posix: (value) => (/^[\w@%:.,/=+-]+$/.test(value) ? value : `'${value.replace(/'/g, "'\\''")}'`),
  // PowerShell ferme une chaîne aussi bien par une apostrophe typographique.
  powershell: (value) =>
    /^[\w:./\\=+-]+$/.test(value) ? value : `'${value.replace(/['\u2018-\u201b]/g, '$&$&')}'`,
  // `%` est lu même entre guillemets : il en sort, précédé de `^`. Une barre
  // inverse devant un guillemet est doublée, sinon elle l'annulerait.
  cmd: (value) =>
    /^[\w:./\\+-]+$/.test(value)
      ? value
      : `"${value.replace(/(\\*)(["%]|$)/g, (_, slashes: string, end: string) => {
        if (end === '"') return `${slashes}${slashes}"\\^""`;
        return end ? `${slashes}${slashes}"^%"` : slashes + slashes;
      })}"`,
};

export const quoteArgument = (value: string, shell: McpShell): string => QUOTE[shell](value);

/**
 * PowerShell retire un `--` nu avant de lancer `claude.ps1`, installé par npm ;
 * entre apostrophes, il arrive toujours.
 */
const separator = (shell: McpShell) => (shell === 'powershell' ? "'--'" : '--');

export function buildMcpClientBlocks(target: McpClientTarget): McpClientBlock[] {
  const env = environment(target);
  const server = { command: target.command, args: [target.bridgePath], env };
  const json = (value: unknown) => JSON.stringify(value, null, 2);
  const servers = json({ mcpServers: { [MCP_SERVER_NAME]: server } });
  const shells: McpShell[] = target.platform === 'win32' ? ['powershell', 'cmd'] : ['posix'];
  const command = (shell: McpShell) => [
    // Le nom d'abord : `--env` accepte plusieurs valeurs et l'avalerait.
    'claude', 'mcp', 'add', MCP_SERVER_NAME, '--scope', 'user',
    ...Object.entries(env).flatMap(([name, value]) => ['--env', quoteArgument(`${name}=${value}`, shell)]),
    separator(shell), quoteArgument(target.command, shell), quoteArgument(target.bridgePath, shell),
  ].join(' ');
  return [
    { id: 'claude-desktop', label: 'Claude Desktop', language: 'json', text: servers },
    {
      id: 'claude-code',
      label: 'Claude Code',
      language: 'shell',
      commands: shells.map((shell) => ({ shell, text: command(shell) })),
    },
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
