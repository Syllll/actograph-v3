import { forwardRef, Module } from '@nestjs/common';
import { UsersModule } from '@users/users.module';
import { SecurityController } from './controllers/security.controller';
import { SecurityService } from './services/security/index.service';
import { TypeOrmExModule } from 'src/database/typeorm-ex.module';
import { LicenseRepository } from './repositories/license.repository';
import { LicenseService } from './services/license/license.service';
import { isWebMode } from 'config/mode';
import { AuthJwtModule } from '@auth-jwt/auth-jwt.module';
import { WebSessionController } from './controllers/web-session.controller';
import { WebSessionService } from './services/web-session.service';
import { WebAccountService } from './services/web-account.service';
import { WebJwtStrategy } from './web-jwt.strategy';
import { WebRetentionTask } from '../cron-tasks/web-retention.task';

@Module({
  imports: [
    forwardRef(() => UsersModule),
    ...(isWebMode() ? [AuthJwtModule] : []),
    TypeOrmExModule.forCustomRepository([LicenseRepository]),
  ],
  controllers: isWebMode() ? [WebSessionController] : [SecurityController],
  providers: [
    SecurityService,
    LicenseService,
    ...(isWebMode()
      ? [WebSessionService, WebAccountService, WebJwtStrategy, WebRetentionTask]
      : []),
  ],
  exports: [SecurityService, LicenseService],
})
export class SecurityModule {}
