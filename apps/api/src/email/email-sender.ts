/** Plain text only. Never include patient details: email is not a protected channel. */
export interface EmailMessage {
  to: string;
  subject: string;
  text: string;
}

/** Features depend on this, so the provider can be chosen or replaced without changing them. */
export abstract class EmailSender {
  /** Throws a 503 if the message was not accepted for delivery. */
  abstract send(message: EmailMessage): Promise<void>;
}
