import { Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createTransport } from 'nodemailer';
import type { Env } from '../config/env.js';
import { type EmailMessage, EmailSender } from './email-sender.js';

@Injectable()
export class SmtpEmailSender extends EmailSender {
  private readonly logger = new Logger(SmtpEmailSender.name);
  private readonly from: string;
  private readonly transport;

  constructor(config: ConfigService<Env, true>) {
    super();
    this.from = config.get('EMAIL_FROM', { infer: true });
    this.transport = createTransport({
      url: config.get('SMTP_URL', { infer: true }),
      connectionTimeout: 5000,
      greetingTimeout: 5000,
      socketTimeout: 10_000,
      disableFileAccess: true,
      disableUrlAccess: true,
    });
  }

  async send(message: EmailMessage): Promise<void> {
    try {
      await this.transport.sendMail({ from: this.from, ...message });
    } catch (error) {
      // SMTP errors can quote the recipient; log the type only.
      const errorType = error instanceof Error ? error.name : 'UnknownError';
      this.logger.error({ event: 'email_send_failure', errorType });
      throw new ServiceUnavailableException({
        statusCode: 503,
        code: 'EMAIL_UNAVAILABLE',
        message: 'The email could not be sent. Try again shortly.',
      });
    }
  }
}
