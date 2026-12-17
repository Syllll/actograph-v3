import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { WebAccountService } from '@core/security/services/web-account.service';

@Injectable()
export class WebRetentionTask implements OnModuleInit, OnModuleDestroy {
  private timer?: NodeJS.Timeout;

  constructor(private readonly accounts: WebAccountService) {}

  onModuleInit() {
    // Relancer aussi après un redémarrage, même sur une instance de courte durée.
    const run = () =>
      this.accounts
        .purge(Number(process.env.WEB_INACTIVE_ACCOUNT_RETENTION_DAYS))
        .catch(() =>
          console.error('Échec de la purge des sessions et comptes web.'),
        );
    this.timer = setInterval(run, 86_400_000);
    return run();
  }

  onModuleDestroy() {
    clearInterval(this.timer);
  }
}
