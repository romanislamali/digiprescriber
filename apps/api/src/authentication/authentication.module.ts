import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { DatabaseModule } from '../database/database.module.js';
import { AccessGuard } from './access.guard.js';
import { AuthenticationController } from './authentication.controller.js';
import { AuthenticationService } from './authentication.service.js';
import { IdentifierHasher } from './identifier-hasher.js';
import { PasswordHasher } from './password-hasher.js';
import { SecurityEventWriter } from './security-event-writer.js';
import { SessionService } from './session.service.js';
import { SignInLimiter } from './sign-in-limiter.js';

@Module({
  imports: [DatabaseModule],
  controllers: [AuthenticationController],
  providers: [
    AuthenticationService,
    IdentifierHasher,
    PasswordHasher,
    SecurityEventWriter,
    SessionService,
    SignInLimiter,
    { provide: APP_GUARD, useClass: AccessGuard }, // applies to every module's routes
  ],
})
export class AuthenticationModule {}
