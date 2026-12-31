import { createHmac } from 'node:crypto';
import { isIPv6 } from 'node:net';
import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '../config/env.js';

/** Keyed hashes, so the database never stores attempted email addresses as text. */
@Injectable()
export class IdentifierHasher {
  constructor(private readonly config: ConfigService<Env, true>) {}

  hash(...parts: string[]): Uint8Array<ArrayBuffer> {
    const key = this.config.get('IDENTIFIER_HASH_KEY', { infer: true });
    return new Uint8Array(createHmac('sha256', key).update(JSON.stringify(parts)).digest());
  }
}

/** One IPv6 customer controls at least a /64, so limits count the network, not the address. */
export function networkOf(ip: string | null): string {
  if (!ip || !isIPv6(ip)) return ip ?? 'unknown';
  const [head = '', tail] = ip.toLowerCase().split('::');
  const left = head ? head.split(':') : [];
  const right = tail ? tail.split(':') : [];
  const zeros = tail === undefined ? 0 : 8 - left.length - right.length;
  const groups = [...left, ...Array<string>(Math.max(zeros, 0)).fill('0'), ...right];
  return groups
    .slice(0, 4)
    .map((group) => group.padStart(4, '0'))
    .join(':');
}
