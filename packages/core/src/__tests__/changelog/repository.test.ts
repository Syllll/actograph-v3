import { readdirSync, readFileSync } from 'fs';
import { join } from 'path';
import { validateChangelogEntry } from '../../changelog';

const directory = join(__dirname, '../../../../../changelog');
const files = readdirSync(directory).filter((name) => name.endsWith('.json'));

describe('fichiers changelog/*.json du dépôt', () => {
  it('existent et décrivent chacun une version différente', () => {
    const versions = files.map((name) => JSON.parse(readFileSync(join(directory, name), 'utf8')).version);
    expect(versions.length).toBeGreaterThan(0);
    expect(new Set(versions).size).toBe(versions.length);
  });

  it.each(files)('%s est valide', (name) => {
    const entry: unknown = JSON.parse(readFileSync(join(directory, name), 'utf8'));
    expect(validateChangelogEntry(entry, { strictKeys: true })).toEqual([]);
    expect(name).toBe(`${(entry as { version: string }).version}.json`);
  });
});
