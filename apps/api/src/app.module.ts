import { resolve } from 'node:path';
import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { AuthenticationModule } from './authentication/authentication.module.js';
import { validateEnv } from './config/env.js';
import { HealthModule } from './health/health.module.js';
import { MedicinesModule } from './medicines/medicines.module.js';
import { PatientsModule } from './patients/patients.module.js';
import { PrescriptionsModule } from './prescriptions/prescriptions.module.js';
import { WorkspacesModule } from './workspaces/workspaces.module.js';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      // Repository root; the depth is the same from src/ and dist/.
      envFilePath: resolve(import.meta.dirname, '../../../.env'),
      validate: validateEnv,
    }),
    AuthenticationModule,
    HealthModule,
    MedicinesModule,
    PatientsModule,
    PrescriptionsModule,
    WorkspacesModule,
  ],
})
export class AppModule {}
