import {
  type ArgumentsHost,
  Catch,
  HttpException,
  InternalServerErrorException,
  Logger,
} from '@nestjs/common';
import { BaseExceptionFilter } from '@nestjs/core';
import type { Response } from 'express';
import { TooManyAttemptsException } from './too-many-attempts.exception.js';

/**
 * Unexpected errors become a plain 500. Database error messages can quote the values being saved,
 * so the message is never logged or returned: only the error's type, code and stack locations.
 */
@Catch()
export class SafeExceptionFilter extends BaseExceptionFilter {
  private readonly logger = new Logger(SafeExceptionFilter.name);

  override catch(exception: unknown, host: ArgumentsHost): void {
    if (exception instanceof TooManyAttemptsException) {
      const response = host.switchToHttp().getResponse<Response>();
      response.setHeader('Retry-After', exception.retryAfterSeconds);
    }
    if (exception instanceof HttpException) {
      super.catch(exception, host);
      return;
    }
    this.logger.error({ event: 'unhandled_error', ...describe(exception) });
    super.catch(new InternalServerErrorException(), host);
  }
}

function describe(exception: unknown) {
  if (!(exception instanceof Error)) return { errorType: 'UnknownError' };
  const code = 'code' in exception && typeof exception.code === 'string' ? exception.code : null;
  const locations = (exception.stack ?? '').split('\n').filter((line) => /^ {4}at /.test(line));
  return { errorType: exception.name, code, locations };
}
