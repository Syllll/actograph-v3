import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { MCP_TOOLS } from '../tools';

const root = join(__dirname, '..');
const sources = (folder: string): string[] =>
  readdirSync(join(root, folder), { withFileTypes: true }).flatMap((entry) => {
    const path = join(folder, entry.name);
    if (entry.isDirectory()) return sources(path);
    return /\.ts$/.test(path) && !/\.spec\.ts$/.test(path) ? [path] : [];
  });
/** Tout ce qu'un fichier importe, y compris par `import()` et `require()`. */
const imports = (file: string) =>
  [
    ...readFileSync(join(root, file), 'utf8').matchAll(
      /(?:from|import|import\(|require\()\s*['"]([^'"]+)['"]/g,
    ),
  ].map((match) => match[1]);

describe('MCP architecture', () => {
  it('keeps the tools away from the database', () => {
    const files = sources('tools');
    expect(files.length).toBeGreaterThan(1);
    for (const file of files) {
      const forbidden = imports(file).filter((path) =>
        /typeorm|\.entity$|entities|repositor|\/db\/|@modelcontextprotocol/.test(
          path,
        ),
      );
      expect([file, forbidden]).toEqual([file, []]);
    }
  });

  it('imports the SDK in one file, itself loaded on demand', () => {
    const files = sources('.');
    expect(
      files.filter((file) =>
        imports(file).some((path) => path.startsWith('@modelcontextprotocol')),
      ),
    ).toEqual([join('server', 'sdk.ts')]);
    for (const file of files) {
      const source = readFileSync(join(root, file), 'utf8');
      expect([
        file,
        /import (?!type )[^;]*?from '[^']*\/sdk'/.test(source),
      ]).toEqual([file, false]);
    }
  });

  it.each(MCP_TOOLS.map((tool) => [tool.name, tool] as const))(
    '%s declares everything a client needs',
    (name, tool) => {
      expect(name).toMatch(/^[a-z_]+$/);
      expect(tool.title).toBeTruthy();
      expect(tool.description.length).toBeGreaterThan(40);
      expect(tool.inputSchema).toMatchObject({
        type: 'object',
        additionalProperties: false,
      });
      expect(Object.keys(tool.annotations).sort()).toEqual([
        'destructiveHint',
        'idempotentHint',
        'openWorldHint',
        'readOnlyHint',
      ]);
      for (const hint of Object.values(tool.annotations)) {
        expect(typeof hint).toBe('boolean');
      }
      expect(tool.annotations.readOnlyHint).toBe(tool.kind === 'read');
    },
  );
});
