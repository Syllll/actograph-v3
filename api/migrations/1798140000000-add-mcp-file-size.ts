import { MigrationInterface, QueryRunner } from 'typeorm';

// Taille des fichiers à télécharger, pour les plafonds par compte. La table ne
// sert qu'au web, mais les entités sont communes aux deux bases. Même schéma
// que migrations/postgres/1798140000000-web-mcp-file-size.ts.
export class AddMcpFileSize1798140000000 implements MigrationInterface {
  name = 'AddMcpFileSize1798140000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      'ALTER TABLE "mcp_files" ADD COLUMN "size" integer NOT NULL DEFAULT (0)',
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('ALTER TABLE "mcp_files" DROP COLUMN "size"');
  }
}
