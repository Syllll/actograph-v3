// Run inside the API container. Send only the consistent SQLite snapshot to stdout.
const fs = require('node:fs');
const os = require('node:os');
const { pipeline } = require('node:stream/promises');
const sqlite = require('node:module').createRequire(process.cwd() + '/package.json')('better-sqlite3');

async function snapshot() {
  const db = new sqlite(process.env.DB_NAME, { readonly: true, fileMustExist: true });
  const dir = fs.mkdtempSync(os.tmpdir() + '/web-backup-');
  const copy = dir + '/snapshot.db';
  try {
    await db.backup(copy);
    const check = new sqlite(copy, { readonly: true });
    try {
      if (check.pragma('quick_check', { simple: true }) !== 'ok') throw new Error('Invalid SQLite snapshot');
    } finally {
      check.close();
    }
    await pipeline(fs.createReadStream(copy), process.stdout);
  } finally {
    db.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
snapshot().catch(error => { console.error(error.message); process.exitCode = 1; });
