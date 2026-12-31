import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { DatabaseModule } from '../database/database.module.js';
import { EmailModule } from '../email/email.module.js';
import { AccessGuard } from './access.guard.js';
import { AttemptLimiter } from './attempt-limiter.js';
import { AuthenticationController } from './authentication.controller.js';
import { AuthenticationService } from './authentication.service.js';
import { IdentifierHasher } from './identifier-hasher.js';
import { PasswordHasher } from './password-hasher.js';
import { PasswordResetService } from './password-reset.service.js';
import { RegistrationService } from './registration.service.js';
import { SecurityEventWriter } from './security-event-writer.js';
import { SessionService } from './session.service.js';

@Module({
  imports: [DatabaseModule, EmailModule],
  controllers: [AuthenticationController],
  providers: [
    AttemptLimiter,
    AuthenticationService,
    IdentifierHasher,
    PasswordHasher,
    PasswordResetService,
    RegistrationService,
    SecurityEventWriter,
    SessionService,
    { provide: APP_GUARD, useClass: AccessGuard }, // applies to every module's routes
  ],
  exports: [SessionService],
})
export class AuthenticationModule {}
