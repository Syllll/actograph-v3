'use strict';

const assert = require('node:assert/strict');
const { readFile } = require('node:fs/promises');
const { userInfo } = require('node:os');
const { DataSource } = require('typeorm');
const { hash } = require('bcryptjs');
const { AllMigrations } = require('../../src/database/all-migrations');

// prod-v3.1.3 ends with AddReadingSortOrder. Leave the upgrade to the subprocess.
async function seedDesktop313(database) {
  const db = await new DataSource({
    type: 'better-sqlite3',
    database,
    migrationsTableName: 'migrations_typeorm',
    migrations: AllMigrations.filter(
      (m) => Number(m.name.slice(-13)) <= 1792600000000,
    ),
  }).initialize();
  try {
    assert.equal((await db.runMigrations()).length, 13);
    const { username } = userInfo();
    await db.query(
      'INSERT INTO "user-jwt" (id,username,password,activated) VALUES (9,?,?,1)',
      ['_pc-' + username, await hash(username, 10)],
    );
    await db.query('INSERT INTO users (id,userJwtId) VALUES (9,9)');
    await db.query(
      "INSERT INTO observations (id,userId,name,mode) VALUES (12,9,'Atelier','calendar')",
    );
    const items = [
      {
        id: 'cat',
        type: 'category',
        name: 'Activité',
        children: [{ id: 'code', type: 'observable', name: 'Lire' }],
      },
    ];
    await db.query(
      "INSERT INTO protocols (observationId,name,items) VALUES (12,'Poste',?)",
      [JSON.stringify(items)],
    );
    for (const [type, name, second] of [
      ['start', '', '00'],
      ['data', 'Lire', '01'],
      ['stop', '', '11'],
    ]) {
      await db.query(
        'INSERT INTO readings (observationId,type,name,dateTime) VALUES (12,?,?,?)',
        [type, name, '2026-01-01 09:00:' + second + '.123'],
      );
    }
  } finally {
    await db.destroy();
  }
}

async function exerciseProjects(request, restart) {
  const json = async (path, body) => {
    const response = await request('/projects' + path, body);
    assert.equal(
      response.status,
      body ? 201 : 200,
      await response.clone().text(),
    );
    return response.json();
  };
  const original = await json(
    '',
    JSON.stringify({ name: 'Lecture', add: [12] }),
  );
  const file = await json('/' + original.id + '/export');
  assert.equal(file.format, 'actograph-project');
  assert.equal(file.version, 1);
  assert.equal(file.chronicles[0].observation.name, 'Atelier');
  assert.equal(
    file.chronicles[0].readings[1].dateTime,
    '2026-01-01T09:00:01.123Z',
  );
  await restart();
  const analysis = async (id) =>
    (await json('/' + id + '/analysis')).chronicles[0];
  const before = await analysis(original.id);
  assert.equal(before.status, 'ready');
  assert.deepEqual(before.periods, [[0, 1000, 11000, 0]]);
  const upload = (bytes) => {
    const form = new FormData();
    form.append(
      'file',
      new Blob([bytes], { type: 'application/json' }),
      'lecture.jproject',
    );
    return json('/import', form);
  };
  const imported = await upload(JSON.stringify(file));
  assert.notEqual(imported.id, original.id);
  const after = await analysis(imported.id);
  assert.notEqual(after.id, before.id);
  assert.deepEqual(after.periods, before.periods);
  assert.equal(after.items[0].children[0].name, 'Lire');
  console.log('Desktop projects OK, populated 3.1.3, export, restart, import');

  // Optional real browser download from e2e/web/projets.spec.cjs.
  if (process.env.ACTOGRAPH_WEB_TEST_PROJECT) {
    const { analyzeProject, projectTables } = require('@actograph/core');
    const web = await upload(
      await readFile(process.env.ACTOGRAPH_WEB_TEST_PROJECT),
    );
    const { project, chronicles } = await json('/' + web.id + '/analysis');
    assert.equal(chronicles.length, 3);
    const view = analyzeProject(project, chronicles);
    const reading = projectTables(view).shared.filter(
      (row) => row.observable === 'Lire',
    );
    assert.deepEqual(
      reading.map((row) => [row.group, row.percentage]),
      [
        ['Avant le changement', 50],
        ['Après le changement', 20],
      ],
    );
    console.log('Web to desktop project OK, same matches and percentages');
  }
}

module.exports = { seedDesktop313, exerciseProjects };
