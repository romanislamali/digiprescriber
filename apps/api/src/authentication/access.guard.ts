import {
  type CanActivate,
  type ExecutionContext,
  ForbiddenException,
  Injectable,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { ROUTE_ACCESS, type RouteAccess } from '../authorization/route-access.js';
import { readSessionCookie } from './session-cookie.js';
import { SessionService } from './session.service.js';

/** Runs before every route. A route that does not declare its access is refused. */
@Injectable()
export class AccessGuard implements CanActivate {
  private readonly logger = new Logger(AccessGuard.name);

  constructor(
    private readonly reflector: Reflector,
    private readonly sessions: SessionService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const access = this.reflector.getAllAndOverride<RouteAccess | undefined>(ROUTE_ACCESS, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (access === 'public') return true;
    if (access !== 'signed-in') {
      this.logger.error(
        `${context.getClass().name}.${context.getHandler().name} does not declare its access`,
      );
      throw new ForbiddenException();
    }

    const request = context.switchToHttp().getRequest<Request>();
    const token = readSessionCookie(request);
    const principal = token ? await this.sessions.resolve(token) : null;
    if (!principal) {
      throw new UnauthorizedException({
        statusCode: 401,
        code: 'SIGN_IN_REQUIRED',
        message: 'Sign in to continue.',
      });
    }
    request.principal = principal;
    return true;
  }
}
