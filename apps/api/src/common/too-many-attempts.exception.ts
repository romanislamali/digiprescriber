import { HttpException } from '@nestjs/common';

/** SafeExceptionFilter also sends the waiting time as a Retry-After header. */
export class TooManyAttemptsException extends HttpException {
  constructor(readonly retryAfterSeconds: number) {
    super(
      {
        statusCode: 429,
        code: 'TOO_MANY_ATTEMPTS',
        message: 'Too many attempts. Try again later.',
        retryAfterSeconds,
      },
      429,
    );
  }
}
