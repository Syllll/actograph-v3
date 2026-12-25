import { MigrationInterface, QueryRunner } from 'typeorm';

// Connexion qui a produit chaque fichier : son lien de téléchargement meurt
// avec elle. Même schéma que migrations/1798150000000-add-mcp-file-link.ts.
export class WebMcpFileLink1798150000000 implements MigrationInterface {
  name = 'WebMcpFileLink1798150000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      'ALTER TABLE "mcp_files" ADD COLUMN "grantId" integer',
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('ALTER TABLE "mcp_files" DROP COLUMN "grantId"');
  }
}
