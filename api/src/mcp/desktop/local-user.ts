import { User } from '@users/entities/user.entity';
import * as os from 'node:os';
import { EntityManager } from 'typeorm';
import { toUserId, UserId } from '../contracts/context';

/**
 * Même règle que `Electron.getLocalUsername`, recopiée pour ne pas importer
 * SecurityModule ; un test vérifie que les deux restent identiques.
 */
export const localUsername = () => `_pc-${os.userInfo().username}`;

/**
 * Compte de la personne assise devant ce poste. La base peut en contenir
 * d'autres (administrateur, ancien nom de session) : jamais par MCP.
 */
export async function findLocalUserId(
  manager: EntityManager,
): Promise<UserId | null> {
  const user = await manager
    .createQueryBuilder(User, 'user')
    .innerJoin('user.userJwt', 'jwt')
    .where('jwt.username = :username', { username: localUsername() })
    .getOne();
  return user && toUserId(user.id);
}
