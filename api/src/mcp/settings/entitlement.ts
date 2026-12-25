import { DateModeEnum, License } from '@core/security/entities/license.entity';
import { readAccessFile } from '@core/security/services/access-file';
import { Injectable } from '@nestjs/common';
import { isDesktopTest } from 'config/desktop-test';
import { isWebMode } from 'config/mode';
import { getConfigPath } from 'config/path';
import * as path from 'node:path';
import { EntityManager } from 'typeorm';
import { McpAccessLevel, toUserId, UserId } from '../contracts/context';
import type { McpEntitlementReason } from '../contracts/settings-api';
import { McpSettings } from '../db/entities/mcp-settings.entity';

const DAY = 86_400_000;

/** Web : au-delà, sans nouvelle connexion au site, l'accès MCP s'arrête. */
export function maxIdleMs(): number {
  const configured = Number(process.env.MCP_WEB_MAX_IDLE_DAYS);
  return (configured > 0 ? configured : 7) * DAY;
}

export interface Entitlement {
  entitled: boolean;
  reason: McpEntitlementReason;
  /** Null sans droit. */
  access: McpAccessLevel | null;
}

const granted = (access: McpAccessLevel): Entitlement => ({
  entitled: true,
  reason: access,
  access,
});

/** Qui a droit au serveur MCP, et à quel niveau. Toute la règle tient dans `check`. */
@Injectable()
export class McpEntitlement {
  /**
   * Tout le monde a accès, les étudiants avec les limites de leur version. Un
   * statut inconnu vaut étudiant : il ne doit jamais donner davantage.
   *
   * Web : seul `MCP_ENTITLEMENT=professional` réserve le site aux licences
   * professionnelles.
   *
   * Bureau : aucune variable d'environnement n'est lue, car chacun peut en poser
   * une sur son poste.
   */
  async check(manager: EntityManager, userId: UserId): Promise<Entitlement> {
    toUserId(userId);
    if (!isWebMode()) {
      const licensed = await hasDesktopLicense(manager, userId);
      return granted(licensed ? 'professional' : 'student');
    }
    const professional = await seenProfessionalOnWeb(manager, userId);
    if (professional) return granted('professional');
    if (process.env.MCP_ENTITLEMENT !== 'professional') {
      return granted('student');
    }
    return {
      entitled: false,
      reason: professional === null ? 'unknown' : 'not-professional',
      access: null,
    };
  }
}

/** Null : statut jamais vu, inconnu, ou vu il y a trop longtemps. */
async function seenProfessionalOnWeb(
  manager: EntityManager,
  userId: UserId,
): Promise<boolean | null> {
  const settings = await manager.findOneBy(McpSettings, { userId });
  if (!settings?.verifiedAt || settings.verifiedProfessional === null) {
    return null;
  }
  if (Date.now() - settings.verifiedAt > maxIdleMs()) return null;
  return settings.verifiedProfessional;
}

/**
 * Même condition que l'accès professionnel de l'application, hors ligne :
 * `access.json` dit « licence » (`Electron.determineAccessFirstStep`) et la
 * licence activée du compte est valide (`loadStoredLicenseOrThrow`). Le fichier
 * compte : revenir à l'accès étudiant laisse la licence activée en base.
 */
async function hasDesktopLicense(
  manager: EntityManager,
  userId: UserId,
): Promise<boolean> {
  // ActoGraph Test refuse les licences, même venues d'un profil recopié.
  if (isDesktopTest()) return false;
  const access = await readAccessFile(
    path.join(await getConfigPath(), 'access.json'),
  );
  if (access?.type !== 'license') return false;
  const license = await manager
    .createQueryBuilder(License, 'license')
    .where('license.user = :userId', { userId })
    .andWhere('license.enabled = :enabled', { enabled: true })
    .getOne();
  return !!license && isValid(license);
}

/**
 * Une colonne `date` relue de SQLite est un texte « AAAA-MM-JJ », que
 * `License.isValid` compare à une date : toujours faux, donc « expirée ». On
 * lui rend de vraies dates ; le jour de fin compte en entier.
 */
function isValid(license: License): boolean {
  const day = (value: unknown, time: string) =>
    new Date(typeof value === 'string' ? `${value}T${time}` : (value as Date));
  license.startDate = day(license.startDate, '00:00:00');
  if (license.dateMode === DateModeEnum.Date && license.endDate) {
    license.endDate = day(license.endDate, '23:59:59.999');
  }
  try {
    return license.isValid().valid;
  } catch {
    // Licence incohérente : l'application la refuse aussi.
    return false;
  }
}
