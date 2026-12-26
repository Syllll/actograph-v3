import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddProjects1798160000000 implements MigrationInterface {
  name = 'AddProjects1798160000000';
  async up(q: QueryRunner) {
    await q.query(`CREATE TABLE "projects" (
      "id" integer PRIMARY KEY AUTOINCREMENT NOT NULL,
      "userId" integer NOT NULL,
      "name" text NOT NULL,
      "description" text NOT NULL,
      "updatedAt" text NOT NULL,
      "revision" text NOT NULL,
      "configuration" text NOT NULL,
      CONSTRAINT "FK_361a53ae58ef7034adc3c06f09f" FOREIGN KEY ("userId") REFERENCES "users" ("id") ON DELETE CASCADE
    )`);
    await q.query('CREATE INDEX "IDX_projects_owner" ON "projects" ("userId")');
    await q.query(`CREATE TABLE "project_members" (
      "projectId" integer NOT NULL,
      "observationId" integer NOT NULL,
      "position" integer NOT NULL,
      "configuration" text NOT NULL,
      PRIMARY KEY ("projectId","observationId"),
      CONSTRAINT "FK_d19892d8f03928e5bfc7313780c" FOREIGN KEY ("projectId") REFERENCES "projects" ("id") ON DELETE CASCADE,
      CONSTRAINT "FK_65920856d2bb1127c75dcfcf119" FOREIGN KEY ("observationId") REFERENCES "observations" ("id") ON DELETE CASCADE
    )`);
    await q.query(
      'CREATE INDEX "IDX_project_members_observation" ON "project_members" ("observationId")',
    );
  }
  async down(q: QueryRunner) {
    await q.query('DROP TABLE "project_members"');
    await q.query('DROP TABLE "projects"');
  }
}
