import { isWebMode } from 'config/mode';
import type { McpSettings } from './entities/mcp-settings.entity';

export interface McpActivation {
  enabled: boolean;
  epoch: number;
}

/**
 * Seule lecture de l'activation. Bureau : éteinte tant que l'utilisateur ne l'a
 * pas allumée. Web : allumée tant qu'il ne l'a pas éteinte, car aucun accès
 * n'existe avant l'écran d'accord de chaque application.
 *
 * L'epoch avance à chaque choix de l'utilisateur : 0, avec ou sans ligne en
 * base, veut donc dire qu'il n'a jamais choisi. Un refus n'est jamais oublié.
 */
export function activationOf(settings: McpSettings | null): McpActivation {
  const epoch = settings?.epoch ?? 0;
  return {
    enabled: settings?.enabled === true || (epoch === 0 && isWebMode()),
    epoch,
  };
}
