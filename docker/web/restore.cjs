// Restore only to a new, empty volume. Never replace a live database.
const fs = require('node:fs');
const { pipeline } = require('node:stream/promises');
const sqlite = require('node:module').createRequire(process.cwd() + '/package.json')('better-sqlite3');

async function restore() {
  const name = process.env.DB_NAME;
  if (!name || ['', '-shm', '-wal', '-journal'].some(s => fs.existsSync(name + s))) {
    throw new Error('Provide an empty recovery volume');
  }
  const temp = name + '.restoring-' + process.pid;
  try {
    await pipeline(process.stdin, fs.createWriteStream(temp, { flags: 'wx', mode: 0o600 }));
    const db = new sqlite(temp, { readonly: true });
    try {
      if (db.pragma('integrity_check', { simple: true }) !== 'ok' || db.pragma('foreign_key_check').length) {
        throw new Error('SQLite integrity check failed');
      }
      const n = db.prepare('SELECT count(*) FROM observations').pluck().get();
      db.prepare('SELECT count(*) FROM web_identities').get();
      console.log('Verified observations:', n);
    } finally { db.close(); }
    fs.linkSync(temp, name);
  } finally {
    for (const suffix of ['', '-wal', '-shm']) fs.rmSync(temp + suffix, {force:true});
  }
}
restore().catch(error => { console.error(error.message); process.exitCode = 1; });
