import { MigrationInterface, QueryRunner } from 'typeorm';

// Instantané de BaseEntity. Ne pas importer les entités ici, leurs évolutions
// doivent pouvoir être rejouées par des migrations ultérieures.
const baseColumns = `
  id SERIAL PRIMARY KEY,
  "createdAt" TIMESTAMP NOT NULL DEFAULT now(),
  "updatedAt" TIMESTAMP NOT NULL DEFAULT now(),
  "deletedAt" TIMESTAMP`;

export class WebPostgres1797510000000 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`CREATE TABLE "user-jwt" (
      ${baseColumns},
      username VARCHAR(255) NOT NULL,
      password VARCHAR(255) NOT NULL,
      activated BOOLEAN NOT NULL DEFAULT false,
      "activationToken" VARCHAR(255),
      "forgetPasswordToken" VARCHAR(255)
    )`);
    await queryRunner.query(`CREATE TABLE users (
      ${baseColumns},
      firstname VARCHAR(200),
      lastname VARCHAR(200),
      "resetPasswordOngoing" BOOLEAN NOT NULL DEFAULT false,
      roles TEXT NOT NULL DEFAULT 'user' CHECK (roles IN ('user', 'admin')),
      "preferDarkTheme" BOOLEAN NOT NULL DEFAULT true,
      "userJwtId" INTEGER UNIQUE CONSTRAINT "FK_90a889fe5298daa8a0310df63cb" REFERENCES "user-jwt"(id)
    )`);
    await queryRunner.query(`CREATE TABLE licenses (
      ${baseColumns},
      type TEXT NOT NULL CHECK (type IN ('Student', 'Ultimate', 'Support')),
      "dateMode" TEXT NOT NULL CHECK ("dateMode" IN ('Duration', 'Date')),
      "startDate" DATE NOT NULL,
      "endDate" DATE,
      duration INTEGER,
      "hasTimeLimit" BOOLEAN NOT NULL DEFAULT true,
      renewable BOOLEAN,
      "actographWebsiteId" INTEGER NOT NULL,
      owner TEXT,
      enabled BOOLEAN NOT NULL DEFAULT false,
      "userId" INTEGER CONSTRAINT "FK_77982aa27a5dad35d47ce3f9ac8" REFERENCES users(id)
    )`);
    await queryRunner.query(`CREATE TABLE observations (
      ${baseColumns},
      name VARCHAR NOT NULL,
      type TEXT NOT NULL DEFAULT 'normal' CHECK (type IN ('normal', 'example')),
      "exampleKey" TEXT,
      description TEXT,
      "videoPath" TEXT,
      mode TEXT CHECK (mode IN ('calendar', 'chronometer')),
      meta TEXT,
      "userId" INTEGER CONSTRAINT "FK_9ccf030cdb323213423413bb623" REFERENCES users(id)
    )`);
    await queryRunner.query(`CREATE TABLE protocols (
      ${baseColumns},
      name TEXT,
      description TEXT,
      items TEXT NOT NULL DEFAULT '[]',
      "observationId" INTEGER UNIQUE CONSTRAINT "FK_fcf8e8a3cbcbaab7e9e595fb312" REFERENCES observations(id),
      "userId" INTEGER CONSTRAINT "FK_3c12c83a8c140f81f85583454cd" REFERENCES users(id)
    )`);
    await queryRunner.query(`CREATE TABLE "activity-graphs" (
      ${baseColumns},
      name TEXT,
      description TEXT,
      "observationId" INTEGER UNIQUE CONSTRAINT "FK_a80c313e0a4eef7f322e2d33786" REFERENCES observations(id)
    )`);
    await queryRunner.query(`CREATE TABLE readings (
      ${baseColumns},
      name TEXT,
      description TEXT,
      type TEXT NOT NULL DEFAULT 'data'
        CHECK (type IN ('start', 'stop', 'pause_start', 'pause_end', 'data')),
      "dateTime" TIMESTAMP NOT NULL,
      "sortOrder" BIGINT,
      "tempId" TEXT,
      "observationId" INTEGER CONSTRAINT "FK_d515abc7191c59a85bd1da94fb2" REFERENCES observations(id)
    )`);

    // Noms des index déclarés par @Index dans le modèle TypeORM initial.
    const tables = [
      'user-jwt',
      'users',
      'licenses',
      'observations',
      'protocols',
      'activity-graphs',
      'readings',
    ];
    for (const table of tables) {
      for (const column of ['createdAt', 'updatedAt', 'deletedAt']) {
        const name = queryRunner.connection.namingStrategy.indexName(table, [
          column,
        ]);
        await queryRunner.query(
          `CREATE INDEX "${name}" ON "${table}" ("${column}")`,
        );
      }
    }
    await queryRunner.query(
      'CREATE UNIQUE INDEX "IDX_da3d4c8b2930a74df43eec09be" ON "user-jwt" (username)',
    );
    // Les libellés et identifiants importés peuvent dépasser la taille d’une
    // entrée B-tree. Les recherches d’égalité restent indexées par hachage.
    await queryRunner.query(
      'CREATE INDEX "IDX_observations_name" ON observations USING HASH (name)',
    );
    await queryRunner.query(
      'CREATE INDEX "IDX_observations_exampleKey" ON observations ("exampleKey")',
    );
    await queryRunner.query(
      'CREATE INDEX "IDX_readings_name" ON readings USING HASH (name)',
    );
    await queryRunner.query(
      'CREATE INDEX "IDX_9690f494454a46bf66dc48c903" ON readings ("dateTime")',
    );
    await queryRunner.query(
      'CREATE INDEX "IDX_0912c2519ffb7fb78b85d73746" ON readings USING HASH ("tempId")',
    );

    // Quotas, listes et effacement complet, y compris les lignes supprimées logiquement.
    await queryRunner.query(
      'CREATE INDEX observations_owner ON observations ("userId", "deletedAt")',
    );
    await queryRunner.query(
      'CREATE INDEX protocols_owner ON protocols ("userId")',
    );
    await queryRunner.query(
      'CREATE INDEX licenses_owner ON licenses ("userId")',
    );
    await queryRunner.query(
      'CREATE INDEX readings_chronology ON readings ("observationId", "dateTime", "sortOrder", id)',
    );

    // Le site fournit un entier JS sûr. Les horodatages des sessions sont
    // exprimés en millisecondes depuis l’époque Unix.
    await queryRunner.query(`CREATE TABLE web_identities (
      "userId" INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      "siteId" BIGINT NOT NULL UNIQUE,
      "lastLoginAt" BIGINT NOT NULL
    )`);
    await queryRunner.query(
      'CREATE INDEX web_identities_last_login ON web_identities ("lastLoginAt")',
    );
    await queryRunner.query(`CREATE TABLE web_sessions (
      sid TEXT PRIMARY KEY,
      "userId" INTEGER NOT NULL REFERENCES web_identities("userId") ON DELETE CASCADE,
      "expiresAt" BIGINT NOT NULL
    )`);
    await queryRunner.query(
      'CREATE UNIQUE INDEX web_sessions_user ON web_sessions ("userId")',
    );
    await queryRunner.query(
      'CREATE INDEX web_sessions_expiry ON web_sessions ("expiresAt")',
    );
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE web_sessions, web_identities, readings,
      "activity-graphs", protocols, observations, licenses, users, "user-jwt"`);
  }
}
