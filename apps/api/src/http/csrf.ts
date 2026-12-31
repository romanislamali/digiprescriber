import { ForbiddenException, UnsupportedMediaTypeException } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * Refuses state-changing requests that did not come from our own page. Applies to every route,
 * including sign-in and sign-out, before the body is read. Threat model:
 * docs/architecture/tenancy-identity-security.md, "CSRF".
 */
export function csrfProtection(webOrigin: string) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (SAFE_METHODS.has(req.method)) {
      next();
      return;
    }
    const origin = req.get('origin');
    const sameOrigin =
      origin === undefined ? req.get('sec-fetch-site') === 'same-origin' : origin === webOrigin;
    if (!sameOrigin) {
      next(
        new ForbiddenException({
          statusCode: 403,
          code: 'CROSS_ORIGIN_REFUSED',
          message: 'This request did not come from the application.',
        }),
      );
      return;
    }
    const mediaType = req.get('content-type')?.split(';')[0]?.trim().toLowerCase();
    if (mediaType !== 'application/json') {
      next(new UnsupportedMediaTypeException('Send application/json.'));
      return;
    }
    next();
  };
}
