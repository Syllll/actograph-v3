/** Porte d'entrée de l'IA : application de bureau, ou site web. */
export type Door = 'desktop' | 'web';

/** Niveau du compte : l'accès étudiant marque les graphes et les statistiques. */
export type McpAccessLevel = 'student' | 'professional';

declare const userIdBrand: unique symbol;

/** Identifiant d'utilisateur vérifié. Seul `toUserId` en produit. */
export type UserId = number & { readonly [userIdBrand]: true };

/**
 * TypeORM ignore en silence une condition dont la valeur est `undefined` ou
 * `null` : un identifiant manquant rendrait les chroniques de tout le monde.
 * Rien n'atteint donc la base sans être passé par ici. Aucune conversion :
 * une chaîne trahit un appelant qui n'a pas lu l'identifiant du bon endroit.
 */
export function toUserId(value: unknown): UserId {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value <= 0) {
    throw new Error('Invalid MCP user id');
  }
  return value as UserId;
}

/** Identité d'un appel, établie par la porte à partir du jeton ou de la clé. */
export interface McpContext {
  userId: UserId;
  door: Door;
  /** Identifiant stable du client : clé de bureau, ou client OAuth. */
  clientId: string;
  /** Nom à montrer à l'utilisateur. */
  clientName: string;
  /** Epoch de la preuve d'accès (voir `McpDb.assertEnabled`). */
  epoch: number;
  /** Niveau du compte à cet appel, décidé par la porte à chaque appel. */
  access: McpAccessLevel;
  /**
   * Le client sait afficher une demande de confirmation. Recalculé par le
   * serveur à chaque appel d'outil ; la porte passe `false`.
   */
  canElicit: boolean;
}
