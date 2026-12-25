import { Injectable } from '@nestjs/common';
import type { McpContext } from '../contracts/context';
import { McpDeliveredFile, MCP_FILE_ROUTE } from '../contracts/files-api';
import { webDoorConfig } from '../web/config';
import { writeExport } from './export-folder';
import { fileBase, urlName } from './file-name';
import { WebFiles } from './web-files.service';

export interface FileToDeliver {
  /** Titre libre, en général le nom de la chronique. */
  title: string;
  /** Ajouté après la date, par exemple `readings`. */
  suffix: string;
  extension: string;
  now: Date;
  mime: string;
}

const pad = (value: number) => String(value).padStart(2, '0');

/** `Réunion du 3 décembre_2026-12-25_readings.csv` */
export function fileNameOf(file: FileToDeliver): string {
  return `${nameOf(file, file.now.toISOString().slice(0, 10))}.${
    file.extension
  }`;
}

const nameOf = ({ title, suffix }: FileToDeliver, stamp: string) =>
  [fileBase(title), stamp, suffix].filter(Boolean).join('_');

/** Remet un fichier à l'utilisateur : un dossier au bureau, un lien sur le web. */
@Injectable()
export class McpFiles {
  constructor(private readonly web: WebFiles) {}

  /** `null` : aucun fichier ne peut être remis ici. */
  async deliver(
    ctx: McpContext,
    file: FileToDeliver,
    content: Uint8Array,
  ): Promise<McpDeliveredFile | null> {
    const { mime, extension, now } = file;
    const bytes = content.byteLength;
    if (ctx.door === 'desktop') {
      // L'heure du poste : deux exports du même jour ne se gênent pas.
      const stamp = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(
        now.getDate(),
      )}_${[now.getHours(), now.getMinutes(), now.getSeconds()]
        .map(pad)
        .join('-')}`;
      const path = await writeExport(
        { name: nameOf(file, stamp), extension },
        content,
      );
      if (!path) return null;
      const fileName = path.split(/[\\/]/).pop() ?? '';
      return { delivery: 'file', path, fileName, mimeType: mime, bytes };
    }
    const door = webDoorConfig();
    if (!door) return null;
    const fileName = fileNameOf(file);
    const { token, expiresAt } = await this.web.store(ctx, {
      name: fileName,
      mime,
      content,
    });
    return {
      delivery: 'link',
      url: `${door.issuer}/${MCP_FILE_ROUTE}/${token}/${urlName(fileName)}`,
      fileName,
      mimeType: mime,
      bytes,
      expiresAt,
    };
  }
}
