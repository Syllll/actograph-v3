import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';

const parser = fileURLToPath(new URL('../release-tag.sh', import.meta.url));

export function assertDesktopTestTag(tag, version) {
  assert.equal(typeof tag, 'string');
  const output = execFileSync('bash', [parser, 'parse', tag], { encoding: 'utf8' });
  const values = Object.fromEntries(output.trim().split('\n').map(line => line.split('=')));
  assert.equal(values.DESKTOP_TEST, 'true', 'Tag must select desktop-test');
  assert.equal(values.VERSION, version, 'Tag and installer versions must match');
}
