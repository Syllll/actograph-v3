import {
  CanActivate,
  ExecutionContext,
  Injectable,
  SetMetadata,
} from '@nestjs/common';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { Reflector } from '@nestjs/core';
import { JwtAuthGuard } from './jwt-auth.guard';

const PUBLIC_WEB_ROUTE = Symbol('publicWebRoute');
export const PublicWebRoute = () => SetMetadata(PUBLIC_WEB_ROUTE, true);

/**
 * Le web refuse par défaut les routes sans garde, y compris si un contrôleur
 * bureau est ajouté par erreur. Nest exécute ensuite le garde JWT déclaré
 * sur la méthode ou la classe, une seule fois pour le quota de la session.
 */
@Injectable()
export class WebRouteGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const handler = context.getHandler();
    if (this.reflector.get<boolean>(PUBLIC_WEB_ROUTE, handler)) return true;

    const guards = this.reflector.getAllAndMerge<unknown[]>(GUARDS_METADATA, [
      context.getClass(),
      handler,
    ]);
    return guards.includes(JwtAuthGuard);
  }
}
