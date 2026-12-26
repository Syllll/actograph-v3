import { DataSource } from 'typeorm';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AllMigrations } from '../../database/all-migrations';

it('migrates a populated pre-MCP desktop, reopens with the old registry and rolls back only projects', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'projects-sqlite-'));
  const database = join(dir, 'desktop.db');
  const previous = AllMigrations.filter(
    (x) => Number(x.name.slice(-13)) <= 1792600000000,
  );
  const open = (migrations: typeof AllMigrations) =>
    new DataSource({
      type: 'better-sqlite3',
      database,
      migrations,
      migrationsRun: true,
      migrationsTableName: 'migrations_typeorm',
    }).initialize();
  let db = await open(previous);
  try {
    await db.query('INSERT INTO users (id) VALUES (9)');
    await db.query(
      "INSERT INTO observations (id,name,userId) VALUES (12,'Essai',9)",
    );
    await db.query(
      "INSERT INTO protocols (observationId,items) VALUES (12,'[]')",
    );
    await db.query(
      "INSERT INTO readings (name,observationId,dateTime) VALUES ('A',12,'2026-01-01 09:00:00.555')",
    );
    const content = () =>
      db.query(
        'SELECT o.*,p.items,r.name AS event,r.dateTime FROM observations o JOIN protocols p ON p.observationId=o.id JOIN readings r ON r.observationId=o.id',
      );
    const before = await content();
    await db.destroy();
    db = await open(AllMigrations);
    expect(await content()).toEqual(before);
    await db.query(
      "INSERT INTO projects VALUES (2,9,'Projet','','now','rev','{}')",
    );
    await db.query("INSERT INTO project_members VALUES (2,12,0,'{}')");
    await db.destroy();
    db = await open(previous);
    expect(await content()).toEqual(before);
    expect(await db.query('SELECT observationId FROM project_members')).toEqual(
      [{ observationId: 12 }],
    );
    await db.destroy();
    db = await open(AllMigrations);
    await db.undoLastMigration();
    expect(
      await db.query(
        "SELECT name FROM sqlite_master WHERE name LIKE 'project%'",
      ),
    ).toEqual([]);
    expect(await content()).toEqual(before);
    expect(await db.query('PRAGMA foreign_key_check')).toEqual([]);
  } finally {
    if (db.isInitialized) await db.destroy();
    rmSync(dir, { recursive: true, force: true });
  }
});
