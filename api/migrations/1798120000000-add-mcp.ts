import { MigrationInterface, QueryRunner } from 'typeorm';

// Tables du serveur MCP, vides tant que l'utilisateur ne l'active pas. Les
// tables OAuth ne servent qu'au web : les entités sont communes aux deux bases.
// Même schéma que migrations/postgres/1798120000000-web-mcp.ts.
export class AddMcp1798120000000 implements MigrationInterface {
  name = 'AddMcp1798120000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`CREATE TABLE "mcp_settings" (
      "userId" integer PRIMARY KEY NOT NULL,
      "enabled" boolean NOT NULL DEFAULT (0),
      "epoch" integer NOT NULL DEFAULT (0),
      "enabledAt" integer,
      "warningAcceptedAt" integer,
      "verifiedAt" integer,
      "verifiedProfessional" boolean,
      CONSTRAINT "FK_5bcab91ae08d3a5ec7098aac107" FOREIGN KEY ("userId") REFERENCES "users" ("id") ON DELETE CASCADE
    )`);
    await queryRunner.query(`CREATE TABLE "mcp_desktop_keys" (
      "id" integer PRIMARY KEY AUTOINCREMENT NOT NULL,
      "userId" integer NOT NULL,
      "hash" text NOT NULL,
      "epoch" integer NOT NULL,
      "createdAt" integer NOT NULL,
      "lastUsedAt" integer,
      CONSTRAINT "FK_e8b556cbb7dfa69e205fcf2a481" FOREIGN KEY ("userId") REFERENCES "users" ("id") ON DELETE CASCADE
    )`);
    await queryRunner.query(
      'CREATE INDEX "IDX_mcp_desktop_keys_user" ON "mcp_desktop_keys" ("userId")',
    );
    await queryRunner.query(
      'CREATE UNIQUE INDEX "IDX_mcp_desktop_keys_hash" ON "mcp_desktop_keys" ("hash")',
    );
    await queryRunner.query(`CREATE TABLE "mcp_interventions" (
      "id" integer PRIMARY KEY AUTOINCREMENT NOT NULL,
      "userId" integer NOT NULL,
      "observationId" integer NOT NULL,
      "door" text NOT NULL,
      "clientName" text NOT NULL,
      "tool" text NOT NULL,
      "kind" text NOT NULL,
      "summary" text NOT NULL,
      "requestId" text,
      "snapshot" text,
      "contentHashBefore" text,
      "contentHashAfter" text,
      "status" text NOT NULL DEFAULT ('done'),
      "pinned" boolean NOT NULL DEFAULT (0),
      "createdAt" integer NOT NULL,
      "undoneAt" integer,
      CONSTRAINT "FK_be1445f8b7fddac1a01ad7e4772" FOREIGN KEY ("userId") REFERENCES "users" ("id") ON DELETE CASCADE
    )`);
    await queryRunner.query(
      'CREATE INDEX "IDX_mcp_interventions_user" ON "mcp_interventions" ("userId")',
    );
    await queryRunner.query(
      'CREATE INDEX "IDX_mcp_interventions_observation" ON "mcp_interventions" ("observationId")',
    );
    await queryRunner.query(
      'CREATE UNIQUE INDEX "IDX_mcp_interventions_request" ON "mcp_interventions" ("userId", "requestId")',
    );
    await queryRunner.query(`CREATE TABLE "mcp_confirmations" (
      "hash" text PRIMARY KEY NOT NULL,
      "userId" integer NOT NULL,
      "epoch" integer NOT NULL,
      "clientId" text NOT NULL,
      "tool" text NOT NULL,
      "targetsHash" text NOT NULL,
      "expiresAt" integer NOT NULL,
      "usedAt" integer,
      CONSTRAINT "FK_2e911bf1ce88bf455f25bb0eb3e" FOREIGN KEY ("userId") REFERENCES "users" ("id") ON DELETE CASCADE
    )`);
    await queryRunner.query(
      'CREATE INDEX "IDX_mcp_confirmations_user" ON "mcp_confirmations" ("userId")',
    );
    await queryRunner.query(
      'CREATE INDEX "IDX_mcp_confirmations_expiry" ON "mcp_confirmations" ("expiresAt")',
    );
    await queryRunner.query(`CREATE TABLE "mcp_files" (
      "id" text PRIMARY KEY NOT NULL,
      "userId" integer NOT NULL,
      "name" text NOT NULL,
      "mime" text NOT NULL,
      "bytes" text NOT NULL,
      "expiresAt" integer NOT NULL,
      CONSTRAINT "FK_01d39ea43e4aae3a7e34b1a71e7" FOREIGN KEY ("userId") REFERENCES "users" ("id") ON DELETE CASCADE
    )`);
    await queryRunner.query(
      'CREATE INDEX "IDX_mcp_files_user" ON "mcp_files" ("userId")',
    );
    await queryRunner.query(
      'CREATE INDEX "IDX_mcp_files_expiry" ON "mcp_files" ("expiresAt")',
    );
    await queryRunner.query(`CREATE TABLE "oauth_grants" (
      "id" text PRIMARY KEY NOT NULL,
      "userId" integer NOT NULL,
      "epoch" integer NOT NULL,
      "clientId" text NOT NULL,
      "redirectUri" text NOT NULL,
      "scope" text NOT NULL,
      "resource" text NOT NULL,
      "codeHash" text NOT NULL,
      "codeChallenge" text NOT NULL,
      "codeExpiresAt" integer NOT NULL,
      "codeUsedAt" integer,
      "createdAt" integer NOT NULL,
      "expiresAt" integer NOT NULL,
      "lastUsedAt" integer,
      "revokedAt" integer,
      "revokeReason" text,
      CONSTRAINT "FK_de580ede188235b530f0e7dc749" FOREIGN KEY ("userId") REFERENCES "users" ("id") ON DELETE CASCADE
    )`);
    await queryRunner.query(
      'CREATE INDEX "IDX_oauth_grants_user" ON "oauth_grants" ("userId")',
    );
    await queryRunner.query(
      'CREATE UNIQUE INDEX "IDX_oauth_grants_code" ON "oauth_grants" ("codeHash")',
    );
    await queryRunner.query(
      'CREATE INDEX "IDX_oauth_grants_expiry" ON "oauth_grants" ("expiresAt")',
    );
    await queryRunner.query(`CREATE TABLE "oauth_tokens" (
      "hash" text PRIMARY KEY NOT NULL,
      "grantId" text NOT NULL,
      "kind" text NOT NULL,
      "expiresAt" integer NOT NULL,
      "usedAt" integer,
      CONSTRAINT "FK_004d9b7b018732269bc8048fd94" FOREIGN KEY ("grantId") REFERENCES "oauth_grants" ("id") ON DELETE CASCADE
    )`);
    await queryRunner.query(
      'CREATE INDEX "IDX_oauth_tokens_grant" ON "oauth_tokens" ("grantId")',
    );
    await queryRunner.query(
      'CREATE INDEX "IDX_oauth_tokens_expiry" ON "oauth_tokens" ("expiresAt")',
    );
    await queryRunner.query(`CREATE TABLE "oauth_used_requests" (
      "hash" text PRIMARY KEY NOT NULL,
      "userId" integer NOT NULL,
      "expiresAt" integer NOT NULL,
      CONSTRAINT "FK_34db7e0957d022ce35656a380ba" FOREIGN KEY ("userId") REFERENCES "users" ("id") ON DELETE CASCADE
    )`);
    await queryRunner.query(
      'CREATE INDEX "IDX_oauth_used_requests_user" ON "oauth_used_requests" ("userId")',
    );
    await queryRunner.query(
      'CREATE INDEX "IDX_oauth_used_requests_expiry" ON "oauth_used_requests" ("expiresAt")',
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    for (const table of [
      'oauth_used_requests',
      'oauth_tokens',
      'oauth_grants',
      'mcp_files',
      'mcp_confirmations',
      'mcp_interventions',
      'mcp_desktop_keys',
      'mcp_settings',
    ]) {
      await queryRunner.query(`DROP TABLE "${table}"`);
    }
  }
}
