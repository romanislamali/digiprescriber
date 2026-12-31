import { randomUUID } from 'node:crypto';
import { createParamDecorator, type ExecutionContext } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';
import type { Caller, Principal } from '../authorization/caller.js';

/** What is known about a request before anyone is signed in. */
export type RequestSource = Pick<Caller, 'requestId' | 'ip'>;

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace -- how Express types are extended
  namespace Express {
    interface Request {
      source: RequestSource;
      /** Set by AccessGuard from a valid session, and nowhere else. */
      principal?: Principal;
    }
  }
}

export function requestContext(req: Request, res: Response, next: NextFunction): void {
  const requestId = randomUUID();
  // IPv4 clients on a dual-stack socket appear as ::ffff:192.0.2.1.
  req.source = { requestId, ip: req.ip?.replace(/^::ffff:(?=\d+\.)/i, '') ?? null };
  res.setHeader('X-Request-Id', requestId);
  res.setHeader('Cache-Control', 'no-store');
  next();
}

export const Source = createParamDecorator(
  (_: unknown, context: ExecutionContext) => context.switchToHttp().getRequest<Request>().source,
);

export const CurrentCaller = createParamDecorator((_: unknown, context: ExecutionContext) => {
  const { principal, source } = context.switchToHttp().getRequest<Request>();
  if (!principal) throw new Error('CurrentCaller used on a route that does not require sign-in');
  return { principal, ...source } satisfies Caller;
});
