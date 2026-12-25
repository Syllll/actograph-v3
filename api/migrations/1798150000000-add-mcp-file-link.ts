import { MigrationInterface, QueryRunner } from 'typeorm';

// Connexion qui a produit chaque fichier : son lien de téléchargement meurt
// avec elle. L'identifiant devient l'empreinte du secret du lien, donc les
// lignes d'avant ne s'ouvrent plus ; elles s'effacent dans l'heure. Même schéma
// que migrations/postgres/1798150000000-web-mcp-file-link.ts.
export class AddMcpFileLink1798150000000 implements MigrationInterface {
  name = 'AddMcpFileLink1798150000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      'ALTER TABLE "mcp_files" ADD COLUMN "grantId" integer',
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('ALTER TABLE "mcp_files" DROP COLUMN "grantId"');
  }
}
