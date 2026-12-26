import {
  CanActivate,
  ExecutionContext,
  HttpException,
  HttpStatus,
  Injectable,
  NestInterceptor,
  CallHandler,
  ServiceUnavailableException,
  BadRequestException,
  PayloadTooLargeException,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  PROJECT_WEB_MAX_READINGS,
  ProjectError,
  ProjectFile,
  projectFileMaxBytes,
  readProjectFile,
} from '@actograph/core';
import { isWebMode } from 'config/mode';
import { join } from 'node:path';
import type { Request, Response } from 'express';
import { findThreadFolder, Thread } from '../../../mcp/domain/render/thread';
import {
  PROJECT_FILE_WORKER,
  tooManyObjects,
  ProjectFileJob,
  ProjectFileReply,
} from './protocol';

/** Un seul import à la fois pour tout le serveur web, bureau exclu. */
export const importGate = { busy: false };

const UPLOAD_MS = 120_000;
const IMPORT_LIMITS = {
  timeoutMs: 60_000,
  maxHeapMb: 192,
  maxGrowthMb: 400,
};

function releaseOnce(): () => void {
  let released = false;
  return () => {
    if (released) return;
    released = true;
    importGate.busy = false;
  };
}

/** Prend la place avant que multer ne lise le corps, et la rend quoi qu'il arrive. */
@Injectable()
export class ProjectImportGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    if (!isWebMode()) return true;
    const http = context.switchToHttp();
    const req = http.getRequest<Request & { importSlot?: ImportSlot }>();
    const res = http.getResponse<Response>();
    if (importGate.busy)
      throw new HttpException(
        { statusCode: 429, message: 'PROJECT_IMPORT_BUSY' },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    importGate.busy = true;
    const release = releaseOnce();
    const slot: ImportSlot = { working: false, release };
    req.importSlot = slot;
    // Connexion coupée ou réponse envoyée : le travail commencé garde sa place
    // jusqu'à sa fin, sinon elle est rendue tout de suite.
    res.once('close', () => {
      clearTimeout(timer);
      if (!slot.working) release();
    });
    // Un envoi qui n'en finit pas ne garde pas la place des autres.
    const timer = setTimeout(() => {
      if (slot.working) return;
      release();
      req.destroy();
    }, UPLOAD_MS);
    timer.unref();
    return true;
  }
}

export interface ImportSlot {
  working: boolean;
  release(): void;
}

/** Limite de taille choisie à chaque envoi : le mode ne se connaît qu'à l'exécution. */
@Injectable()
export class ProjectUploadInterceptor implements NestInterceptor {
  private readonly inner = new Map<boolean, NestInterceptor>();
  intercept(context: ExecutionContext, next: CallHandler) {
    const web = isWebMode();
    let inner = this.inner.get(web);
    if (!inner) {
      const Interceptor = FileInterceptor('file', {
        limits: { fileSize: projectFileMaxBytes(web), files: 1, fields: 0 },
      });
      inner = new Interceptor();
      this.inner.set(web, inner);
    }
    return inner.intercept(context, next);
  }
}

function fail(code: string): never {
  if (code === 'PROJECT_TOO_LARGE') throw new PayloadTooLargeException(code);
  throw new BadRequestException(code);
}

const blank = (c: number) =>
  c === 0x20 || c === 0x0a || c === 0x0d || c === 0x09;

/**
 * Lit et contrôle le fichier. Sur le web, dans un fil à part dont la mémoire
 * est plafonnée : l'API reste disponible, et un fichier pathologique n'arrête
 * que ce fil. Sur le bureau, sur place : un seul utilisateur, 100 Mio permis.
 */
export async function readProjectUpload(bytes: Buffer): Promise<ProjectFile> {
  const web = isWebMode();
  if (bytes.length > projectFileMaxBytes(web)) fail('PROJECT_TOO_LARGE');
  let first = 0;
  // Un fichier de projet est un objet JSON, jamais un tableau.
  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) first = 3;
  while (first < bytes.length && blank(bytes[first])) first++;
  if (bytes[first] !== 0x7b) fail('PROJECT_FILE_INVALID');
  const folder = web
    ? findThreadFolder(PROJECT_FILE_WORKER, { fromSources: false })
    : null;
  if (!folder) {
    if (web && tooManyObjects(bytes)) fail('PROJECT_TOO_MANY_READINGS');
    try {
      const content = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
      const file = readProjectFile(content);
      if (web) assertReadings(file);
      return file;
    } catch (e) {
      if (e instanceof ProjectError) fail(e.code);
      fail('PROJECT_FILE_INVALID');
    }
  }
  const job: ProjectFileJob = { bytes, maxReadings: PROJECT_WEB_MAX_READINGS };
  const thread = await Thread.start(
    join(folder, PROJECT_FILE_WORKER),
    job,
    IMPORT_LIMITS,
    {
      tooHeavy: () => new ProjectError('PROJECT_TOO_LARGE'),
      unavailable: () => new ServiceUnavailableException('PROJECT_UNAVAILABLE'),
    },
    {},
  );
  try {
    const reply = await thread.next<ProjectFileReply>();
    if (reply.ok) return reply.file;
    fail(reply.code);
  } catch (e) {
    if (e instanceof ProjectError) fail(e.code);
    throw e;
  } finally {
    await thread.close();
  }
}

export function assertReadings(file: ProjectFile) {
  let total = 0;
  for (const c of file.chronicles) total += c.readings?.length ?? 0;
  if (total > PROJECT_WEB_MAX_READINGS) fail('PROJECT_TOO_MANY_READINGS');
}
