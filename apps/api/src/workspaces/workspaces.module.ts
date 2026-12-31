import { Module } from '@nestjs/common';
import { AuthenticationModule } from '../authentication/authentication.module.js';
import { DatabaseModule } from '../database/database.module.js';
import { WorkspacesController } from './workspaces.controller.js';

@Module({
  imports: [AuthenticationModule, DatabaseModule],
  controllers: [WorkspacesController],
})
export class WorkspacesModule {}
