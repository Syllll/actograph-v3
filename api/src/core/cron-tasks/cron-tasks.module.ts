import { Module } from '@nestjs/common';
import { AuthJwtModule } from '@auth-jwt/auth-jwt.module';
import { CronTasks } from './cron-tasks';
import { UsersModule } from '@users/users.module';

@Module({
  imports: [AuthJwtModule, UsersModule],
  controllers: [],
  providers: [CronTasks],
  exports: [],
})
export class CronTasksModule {}
