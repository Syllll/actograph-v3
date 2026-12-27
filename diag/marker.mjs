// Témoin dans la base locale : une ligne écrite avant, relue après la mise à jour.
import { DatabaseSync } from 'node:sqlite';
import { existsSync, readdirSync } from 'node:fs';
import path from 'node:path';
const [action, dir] = process.argv.slice(2);
const file = path.join(process.env.APPDATA, dir, 'actograph.sqlite');
if (!existsSync(file)) { console.log('no database', existsSync(path.dirname(file)) ? readdirSync(path.dirname(file)).join(' ') : ''); process.exit(0); }
const db = new DatabaseSync(file, { timeout: 5000 });
if (action === 'write') { db.exec("create table if not exists bench_marker(v text); insert into bench_marker values('kept')"); }
const n = db.prepare("select count(*) n from sqlite_master where name='bench_marker'").get().n ? db.prepare('select count(*) n from bench_marker').get().n : 0;
const users = db.prepare("select count(*) n from sqlite_master where type='table'").get().n;
console.log(`marker rows ${n}, tables ${users}, integrity ${db.prepare('pragma integrity_check').get().integrity_check}`);
