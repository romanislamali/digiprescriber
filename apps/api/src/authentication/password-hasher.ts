import { argon2, type Argon2Parameters, randomBytes, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { Injectable, ServiceUnavailableException } from '@nestjs/common';

const deriveKey = promisify(argon2);

/** Above the OWASP minimum (19 MiB, 2 passes). Tune on the production server. */
const COST = { memory: 65_536, passes: 2, parallelism: 1 }; // memory in KiB
const TAG_LENGTH = 32;

/** Each hash needs 64 MiB, so a burst of sign-ins must not run them all at once. */
const MAX_CONCURRENT = 2;
const MAX_WAITING = 50;

const FORMAT = /^\$argon2id\$v=19\$m=(\d+),t=(\d+),p=(\d+)\$([A-Za-z0-9+/]+)\$([A-Za-z0-9+/]+)$/;

const encode = (bytes: Buffer) => bytes.toString('base64').replace(/=+$/, '');

/** Argon2id in the standard "$argon2id$..." format, which records the cost used for each hash. */
@Injectable()
export class PasswordHasher {
  private running = 0;
  private readonly waiting: (() => void)[] = [];
  private readonly decoy = this.hash(randomBytes(32).toString('hex'));

  constructor() {
    // Reported when awaited; without this an early failure would stop the process.
    this.decoy.catch(() => undefined);
  }

  async hash(password: string): Promise<string> {
    const nonce = randomBytes(16);
    const tag = await this.derive({ ...COST, message: password, nonce, tagLength: TAG_LENGTH });
    const { memory, passes, parallelism } = COST;
    return `$argon2id$v=19$m=${memory},t=${passes},p=${parallelism}$${encode(nonce)}$${encode(tag)}`;
  }

  /** With no stored hash it does the same work and returns false, so timing reveals little. */
  async verify(password: string, storedHash: string | null): Promise<boolean> {
    const [, memory, passes, parallelism, nonce, tag] =
      FORMAT.exec(storedHash ?? (await this.decoy)) ?? [];
    if (!nonce || !tag) throw new Error('Unrecognised password hash format');
    const expected = Buffer.from(tag, 'base64');
    const actual = await this.derive({
      message: password,
      nonce: Buffer.from(nonce, 'base64'),
      memory: Number(memory),
      passes: Number(passes),
      parallelism: Number(parallelism),
      tagLength: expected.length,
    });
    return timingSafeEqual(actual, expected) && storedHash !== null;
  }

  private async derive(parameters: Argon2Parameters): Promise<Buffer> {
    if (this.running >= MAX_CONCURRENT) {
      if (this.waiting.length >= MAX_WAITING) {
        throw new ServiceUnavailableException('Too many sign-ins at once. Try again shortly.');
      }
      // The finishing call hands its place over, so `running` stays unchanged.
      await new Promise<void>((resolve) => this.waiting.push(resolve));
    } else {
      this.running += 1;
    }
    try {
      return await deriveKey('argon2id', parameters);
    } finally {
      const next = this.waiting.shift();
      if (next) next();
      else this.running -= 1;
    }
  }
}
