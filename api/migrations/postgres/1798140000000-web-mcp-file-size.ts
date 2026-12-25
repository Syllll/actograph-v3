import { MigrationInterface, QueryRunner } from 'typeorm';

// Taille des fichiers à télécharger, pour les plafonds par compte. Même schéma
// que migrations/1798140000000-add-mcp-file-size.ts.
export class WebMcpFileSize1798140000000 implements MigrationInterface {
  name = 'WebMcpFileSize1798140000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      'ALTER TABLE "mcp_files" ADD COLUMN "size" integer NOT NULL DEFAULT 0',
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('ALTER TABLE "mcp_files" DROP COLUMN "size"');
  }
}
