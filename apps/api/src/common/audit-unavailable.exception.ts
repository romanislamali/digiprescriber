import { ServiceUnavailableException } from '@nestjs/common';

export class AuditUnavailableException extends ServiceUnavailableException {
  constructor() {
    super({
      statusCode: 503,
      code: 'AUDIT_UNAVAILABLE',
      message: 'The request could not be recorded, so it was not completed.',
    });
  }
}
