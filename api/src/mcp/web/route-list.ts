/** Pour les tests : toutes les routes enregistrées, et ce qui les garde. */
import { INestApplication, RequestMethod } from '@nestjs/common';
import {
  GUARDS_METADATA,
  METHOD_METADATA,
  PATH_METADATA,
} from '@nestjs/common/constants';
import { ModulesContainer } from '@nestjs/core';
import { JwtAuthGuard } from '@users/guards/jwt-auth.guard';
import { McpTokenGuard } from './mcp-token.guard';

export interface RouteInfo {
  method: string;
  path: string;
  guard: 'session' | 'mcp-token' | 'public' | 'refused';
}

export function listRoutes(app: INestApplication): RouteInfo[] {
  const routes: RouteInfo[] = [];
  for (const module of app.get(ModulesContainer).values()) {
    for (const { metatype } of module.controllers.values()) {
      if (!metatype) continue;
      const { prototype } = metatype;
      for (const name of Object.getOwnPropertyNames(prototype)) {
        const handler = prototype[name];
        if (name === 'constructor' || typeof handler !== 'function') continue;
        const path = Reflect.getMetadata(PATH_METADATA, handler);
        if (path === undefined) continue;
        const guards: unknown[] = [
          ...(Reflect.getMetadata(GUARDS_METADATA, metatype) ?? []),
          ...(Reflect.getMetadata(GUARDS_METADATA, handler) ?? []),
        ];
        // Le marqueur est un symbole privé de la garde : on le retrouve par lui.
        const marked = Reflect.getMetadataKeys(handler).some(
          (key) => String(key) === 'Symbol(publicWebRoute)',
        );
        for (const prefix of [
          Reflect.getMetadata(PATH_METADATA, metatype),
        ].flat()) {
          for (const end of [path].flat()) {
            routes.push({
              method:
                RequestMethod[Reflect.getMetadata(METHOD_METADATA, handler)],
              path: `/${prefix}/${end}`.replace(/\/+/g, '/'),
              guard: guards.includes(JwtAuthGuard)
                ? 'session'
                : guards.includes(McpTokenGuard)
                ? 'mcp-token'
                : marked
                ? 'public'
                : 'refused',
            });
          }
        }
      }
    }
  }
  return routes;
}
