import { ProjectsModule } from './projects/projects.module';
import { Module } from '@nestjs/common';
import { UsersModule } from './users/users.module';
import { CronTasksModule } from './cron-tasks/cron-tasks.module';
import { TypeOrmExModule } from 'src/database/typeorm-ex.module';
import { SecurityModule } from './security/index.module';
import { ObservationsModule } from './observations/index.module';
import { McpModule } from '../mcp/mcp.module';

@Module({
  imports: [
    TypeOrmExModule.forCustomRepository([]),
    UsersModule,
    SecurityModule,
    CronTasksModule,
    ObservationsModule,
    ProjectsModule,
    McpModule,
  ],
  controllers: [],
  providers: [],
})
export class CoreModule {}
