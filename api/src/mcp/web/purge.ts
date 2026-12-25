import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { WebAuthorization } from './authorization.service';
import { WebGrants } from './grants.service';

const HOUR = 3_600_000;

/** Efface les autorisations, jetons et demandes périmés. */
@Injectable()
export class WebDoorPurge implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger('McpWeb');
  private timer?: NodeJS.Timeout;

  constructor(
    private readonly grants: WebGrants,
    private readonly authorization: WebAuthorization,
  ) {}

  onModuleInit(): void {
    this.timer = setInterval(() => void this.run(), HOUR);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    clearInterval(this.timer);
  }

  async run(): Promise<void> {
    try {
      await this.grants.purge();
      await this.authorization.purge();
    } catch {
      this.logger.error('Purge of expired connections failed');
    }
  }
}
