import { PROJECT_CASES } from './project-isolation';
import { READ_ISOLATION_CASES } from '../tools/read/isolation-cases';
import { RENDER_ISOLATION_CASES } from '../tools/render/isolation-cases';
import { WRITE_ISOLATION_CASES } from '../tools/write/isolation-cases';
import { IsolationCase, SECRET } from './isolation-case';

/**
 * Isolation entre comptes. Chaque outil du registre doit avoir ici un cas : un
 * outil ajouté sans cas fait échouer la suite.
 *
 * Un cas appelle l'outil avec le contexte d'Alice et, s'il en prend, tous les
 * identifiants de Bob (chronique, relevé, élément de protocole, intervention,
 * ticket, fichier). `SECRET` est dans toutes les données de Bob : il ne doit
 * jamais apparaître dans une réponse, ni les données de Bob changer.
 *
 * Joués deux fois : sur l'intégration du SDK (`isolation.spec.ts`), et avec de
 * vrais jetons par la porte web (`web/isolation.spec.ts`).
 */
export const ISOLATION_CASES: Record<string, IsolationCase> = {
  list_chronicles: {
    calls: (bob) => [
      {},
      { search: SECRET },
      { cursor: bob.chronicleId },
      { limit: 200 },
    ],
    check: (result) => {
      expect(result.isError).toBeFalsy();
      for (const { name } of result.structuredContent.chronicles) {
        expect(name).toBe('Alice');
      }
    },
  },
  ...PROJECT_CASES,
  ...READ_ISOLATION_CASES,
  ...RENDER_ISOLATION_CASES,
  ...WRITE_ISOLATION_CASES,
};
