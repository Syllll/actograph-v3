import { lockObservationOwner } from '@core/observations/services/observation-quota';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Optional,
} from '@nestjs/common';
import { isWebMode } from 'config/mode';
import { EntityManager, IsNull } from 'typeorm';
import { toUserId, UserId } from '../contracts/context';
import type {
  McpDesktopKeyResponse,
  McpEnableRequest,
  McpSettingsView,
} from '../contracts/settings-api';
import { activationOf } from '../db/activation';
import { McpConfirmation } from '../db/entities/mcp-confirmation.entity';
import { McpDesktopKey } from '../db/entities/mcp-desktop-key.entity';
import { McpFile } from '../db/entities/mcp-file.entity';
import { McpSettings } from '../db/entities/mcp-settings.entity';
import { OAuthGrant } from '../db/entities/oauth-grant.entity';
import { OAuthToken } from '../db/entities/oauth-token.entity';
import { McpDb } from '../db/mcp-db';
import { DesktopDoor } from '../desktop/desktop-door';
import { replaceDesktopKey } from '../desktop/desktop-keys';
import { endpointFilePath } from '../desktop/endpoint-file';
import { findLocalUserId } from '../desktop/local-user';
import { McpEntitlement } from './entitlement';

/** Ce que la session web sait du compte (voir `WebUser`). */
export interface WebVisit {
  signedInAt?: number;
  professionalUntil?: number | null;
}

const RECENT_SIGN_IN = 15 * 60_000;

/**
 * Ouvrir un accès durable demande de s'être connecté au site à l'instant : un
 * jeton de session volé, ou un poste laissé ouvert, n'y suffit pas.
 */
export function signedInRecently({ signedInAt }: WebVisit): boolean {
  return (
    typeof signedInAt === 'number' && Date.now() - signedInAt < RECENT_SIGN_IN
  );
}

export const loginTooOld = () =>
  new ForbiddenException({
    statusCode: 403,
    code: 'MCP_LOGIN_TOO_OLD',
    message: 'Sign in again before giving access to an AI application',
  });

/** Dans une transaction qui tient déjà le verrou du compte. */
export async function recordWebStatus(
  manager: EntityManager,
  userId: UserId,
  { signedInAt, professionalUntil }: WebVisit,
): Promise<void> {
  if (professionalUntil === undefined || signedInAt === undefined) return;
  await manager.save(McpSettings, {
    userId,
    verifiedAt: signedInAt,
    verifiedProfessional:
      professionalUntil !== null && professionalUntil > Date.now(),
  });
}

/** Activation de la fonction, par utilisateur. */
@Injectable()
export class McpSettingsService {
  constructor(
    private readonly db: McpDb,
    private readonly entitlement: McpEntitlement,
    @Optional() private readonly door?: DesktopDoor,
  ) {}

  /** Bureau : seul compte autorisé à toucher à ces réglages. */
  findLocalUserId(): Promise<UserId | null> {
    return this.db.read(findLocalUserId);
  }

  async view(id: UserId): Promise<McpSettingsView> {
    const userId = toUserId(id);
    const { settings, entitlement, key } = await this.db.read(
      async (manager) => ({
        settings: await manager.findOneBy(McpSettings, { userId }),
        entitlement: await this.entitlement.check(manager, userId),
        key: this.door && (await manager.findOneBy(McpDesktopKey, { userId })),
      }),
    );
    return {
      enabled: activationOf(settings).enabled,
      entitled: entitlement.entitled,
      entitlementReason: entitlement.reason,
      access: entitlement.access,
      door: isWebMode() ? 'web' : 'desktop',
      enabledAt: settings?.enabledAt ?? null,
      ...(this.door && {
        desktop: {
          ...this.door.state,
          endpointFile: endpointFilePath(),
          key: key
            ? { createdAt: key.createdAt, lastUsedAt: key.lastUsedAt }
            : null,
        },
      }),
    };
  }

  /**
   * L'epoch avance à l'activation comme à la désactivation : rien de ce qui a
   * été délivré avant une coupure ne revit après.
   */
  async enable(id: UserId, { acceptedWarning }: McpEnableRequest) {
    const userId = toUserId(id);
    if (acceptedWarning !== true) {
      throw new BadRequestException('The warning must be accepted');
    }
    await this.write(userId, async (manager) => {
      await this.assertEntitled(manager, userId);
      const { enabled, epoch } = activationOf(
        await manager.findOneBy(McpSettings, { userId }),
      );
      if (enabled) return;
      const now = Date.now();
      await manager.save(McpSettings, {
        userId,
        enabled: true,
        epoch: epoch + 1,
        enabledAt: now,
        warningAcceptedAt: now,
      });
    });
    await this.door?.sync();
  }

  /**
   * Sur PostgreSQL, le verrou du compte fait attendre la fin des écritures MCP
   * en cours : quand cette méthode rend la main, plus aucune ne peut aboutir.
   */
  async disable(id: UserId): Promise<void> {
    const userId = toUserId(id);
    await this.write(userId, async (manager) => {
      const { enabled, epoch } = activationOf(
        await manager.findOneBy(McpSettings, { userId }),
      );
      // Crée la ligne si elle manque : sur le web, elle garde le refus.
      if (enabled) {
        await manager.save(McpSettings, {
          userId,
          enabled: false,
          epoch: epoch + 1,
        });
      }
      await manager.delete(McpDesktopKey, { userId });
      await manager.delete(McpConfirmation, { userId });
      await manager.delete(McpFile, { userId });
      for (const { id: grantId } of await manager.findBy(OAuthGrant, {
        userId,
      })) {
        await manager.delete(OAuthToken, { grantId });
      }
      await manager.update(
        OAuthGrant,
        { userId, revokedAt: IsNull() },
        { revokedAt: Date.now(), revokeReason: 'disabled' },
      );
    });
    await this.door?.sync();
  }

  /** La clé n'existe en clair que dans cette réponse. */
  async createDesktopKey(id: UserId): Promise<McpDesktopKeyResponse> {
    const userId = toUserId(id);
    const key = await this.write(userId, async (manager) => {
      await this.assertEntitled(manager, userId);
      const settings = await manager.findOneBy(McpSettings, { userId });
      if (!settings?.enabled) {
        throw new ConflictException({
          statusCode: 409,
          code: 'MCP_DISABLED',
          message: 'AI access is turned off',
        });
      }
      return replaceDesktopKey(manager, userId, settings.epoch);
    });
    // Rouvre l'écoute si elle avait échoué à l'activation.
    await this.door?.sync();
    return { key, endpointFile: endpointFilePath() };
  }

  /**
   * Web : statut constaté par le site à la connexion. `undefined` (site
   * injoignable) ne prolonge ni ne retire rien ; `null` (étudiant) retire le
   * droit tout de suite.
   *
   * Daté de la connexion, pas de la visite : revenir dans une session ouverte
   * ne prouve rien de plus sur le compte et ne repousse aucune échéance.
   *
   * Crée la ligne si elle manque, sans rien changer à l'activation : l'interface
   * n'appelle ceci que pour qui ouvre la section.
   */
  async recordWebVisit(id: UserId, session: WebVisit): Promise<void> {
    const userId = toUserId(id);
    if (session.professionalUntil === undefined) return;
    await this.write(userId, (manager) =>
      recordWebStatus(manager, userId, session),
    );
  }

  /** Verrou du compte d'abord, dans l'ordre suivi par l'effacement de compte. */
  private write<T>(
    userId: UserId,
    fn: (manager: EntityManager) => Promise<T>,
  ): Promise<T> {
    return this.db.write([], async (manager) => {
      await lockObservationOwner(manager, userId);
      return fn(manager);
    });
  }

  private async assertEntitled(manager: EntityManager, userId: UserId) {
    const { entitled, reason } = await this.entitlement.check(manager, userId);
    if (!entitled) {
      throw new ForbiddenException({
        statusCode: 403,
        code: 'MCP_NOT_ENTITLED',
        reason,
        message: 'AI access is not available for this account',
      });
    }
  }
}
