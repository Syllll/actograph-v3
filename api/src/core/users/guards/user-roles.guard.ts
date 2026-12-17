import { Injectable, CanActivate, ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';

import { UserRoleEnum } from '../utils/user-role.enum';

/**
 * Guard pour vérifier les rôles des utilisateurs.
 * Vérifie si l'utilisateur authentifié a les rôles requis pour accéder à une route.
 * Les rôles requis sont définis via le décorateur @Roles() sur la méthode ou sa classe.
 *
 * Règles de vérification :
 * - Sans rôle déclaré, l’authentification reste requise
 * - Les administrateurs ont toujours accès à toutes les routes
 * - Un utilisateur doit avoir au moins un des rôles autorisés
 */
@Injectable()
export class UserRolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  /**
   * Vérifie si l'utilisateur peut accéder à la route en fonction de ses rôles.
   *
   * @param context - Le contexte d'exécution de la requête
   * @returns true si l'utilisateur a les permissions nécessaires, false sinon
   */
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest();
    if (!request.user) return false;

    const authorizedRoles = this.reflector.getAllAndOverride<string[]>(
      'roles',
      [context.getHandler(), context.getClass()],
    );
    return (
      !authorizedRoles || this.matchRoles(authorizedRoles, request.user.roles)
    );
  }

  /**
   * Compare les rôles autorisés avec les rôles de l'utilisateur.
   *
   * @param authorizedRoles - Les rôles autorisés pour la route
   * @param userRoles - Les rôles de l'utilisateur authentifié
   * @returns true si l'utilisateur a les permissions nécessaires :
   *   - Les administrateurs ont toujours accès
   *   - L'utilisateur doit avoir au moins un des rôles autorisés
   */
  private matchRoles(
    authorizedRoles: string[],
    userRoles: string[] | undefined,
  ): boolean {
    if (!Array.isArray(userRoles) || userRoles.length === 0) return false;
    // Les administrateurs ont toujours accès
    if (userRoles.includes(UserRoleEnum.Admin)) return true;
    // L'utilisateur doit avoir au moins un des rôles autorisés
    return authorizedRoles.some((authorizedRole) =>
      userRoles.includes(authorizedRole),
    );
  }
}
