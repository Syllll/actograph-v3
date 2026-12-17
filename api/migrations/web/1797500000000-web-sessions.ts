import { MigrationInterface, QueryRunner } from 'typeorm';

// Enregistrée uniquement dans la configuration web. Les utilisateurs du bureau
// ne sont jamais associés automatiquement à une identité du site.
export class WebSessions1797500000000 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`CREATE TABLE web_identities (
      userId INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      siteId INTEGER NOT NULL UNIQUE,
      lastLoginAt INTEGER NOT NULL
    )`);
    await queryRunner.query(`CREATE TABLE web_sessions (
      sid TEXT NOT NULL PRIMARY KEY,
      userId INTEGER NOT NULL REFERENCES web_identities(userId) ON DELETE CASCADE,
      expiresAt INTEGER NOT NULL
    )`);
    await queryRunner.query(
      'CREATE UNIQUE INDEX web_sessions_user ON web_sessions(userId)',
    );
    await queryRunner.query(
      'CREATE INDEX web_sessions_expiry ON web_sessions(expiresAt)',
    );
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE web_sessions');
    await queryRunner.query('DROP TABLE web_identities');
  }
}
