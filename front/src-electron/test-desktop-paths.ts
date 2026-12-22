import fs from 'fs';
import path from 'path';

export function ensureTestDirectory(root: string, name: string): string {
  const directory = path.join(fs.realpathSync(root), name);
  fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
  if (!fs.lstatSync(directory).isDirectory()) {
    throw new Error(`Invalid ActoGraph Test directory: ${directory}`);
  }
  fs.accessSync(directory, fs.constants.R_OK | fs.constants.W_OK);
  return directory;
}
