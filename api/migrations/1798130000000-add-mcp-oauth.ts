import { MigrationInterface, QueryRunner } from 'typeorm';

// Porte web du serveur MCP. Les tables d'autorisation sont refaites plutôt que
// modifiées : aucune version publiée ne les a remplies, et un accord perdu se
// redonne en un clic. Même schéma que migrations/postgres/1798130000000-web-mcp-oauth.ts.
export class AddMcpOauth1798130000000 implements MigrationInterface {
  name = 'AddMcpOauth1798130000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await this.drop(queryRunner);
    await queryRunner.query(`CREATE TABLE "oauth_grants" (
      "id" integer PRIMARY KEY AUTOINCREMENT NOT NULL,
      "userId" integer NOT NULL,
      "epoch" integer NOT NULL,
      "clientId" text NOT NULL,
      "clientOrigin" text NOT NULL,
      "clientName" text,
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
      "seenAt" integer,
      "revokeReason" text,
      CONSTRAINT "FK_de580ede188235b530f0e7dc749" FOREIGN KEY ("userId") REFERENCES "users" ("id") ON DELETE CASCADE
    )`);
    await this.finish(queryRunner, 'integer');
    await queryRunner.query(
      'ALTER TABLE "oauth_used_requests" ADD COLUMN "usedAt" integer',
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await this.drop(queryRunner);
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
    await this.finish(queryRunner, 'text');
    await queryRunner.query(
      'ALTER TABLE "oauth_used_requests" DROP COLUMN "usedAt"',
    );
  }

  private async drop(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE "oauth_tokens"');
    await queryRunner.query('DROP TABLE "oauth_grants"');
  }

  /** Index des autorisations, et jetons : seul le type de leur lien change. */
  private async finish(
    queryRunner: QueryRunner,
    grantId: 'integer' | 'text',
  ): Promise<void> {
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
      "grantId" ${grantId} NOT NULL,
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
  }
}
