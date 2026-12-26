import { MigrationInterface, QueryRunner } from 'typeorm';

/** Journal indépendant des tables de projets et de chroniques. */
export class AddMcpProjectHistory1798155000000 implements MigrationInterface {
  name = 'AddMcpProjectHistory1798155000000';
  async up(q: QueryRunner) {
    const pg = q.connection.options.type === 'postgres';
    const time = pg ? 'bigint' : 'integer';
    await q.query(`CREATE TABLE "mcp_project_interventions" (
      "id" ${
        pg ? 'serial PRIMARY KEY' : 'integer PRIMARY KEY AUTOINCREMENT NOT NULL'
      },
      "userId" integer NOT NULL,
      "projectId" integer NOT NULL,
      "name" text NOT NULL,
      "door" text NOT NULL,
      "clientName" text NOT NULL,
      "tool" text NOT NULL,
      "kind" text NOT NULL,
      "summary" text NOT NULL,
      "requestId" text,
      "requestHash" text,
      "undoTarget" integer,
      "contentHashBefore" text,
      "contentHashAfter" text,
      "snapshot" text NOT NULL,
      "createdAt" ${time} NOT NULL,
      "undoneAt" ${time},
      CONSTRAINT "FK_project_history_owner" FOREIGN KEY ("userId") REFERENCES "users" ("id") ON DELETE CASCADE
    )`);
    await q.query(
      'CREATE INDEX "IDX_project_history" ON "mcp_project_interventions" ("userId","projectId")',
    );
    await q.query(
      'CREATE UNIQUE INDEX "IDX_project_request" ON "mcp_project_interventions" ("userId","requestId")',
    );
  }
  async down(q: QueryRunner) {
    await q.query('DROP TABLE "mcp_project_interventions"');
  }
}
