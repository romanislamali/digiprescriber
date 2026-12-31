import { BadRequestException } from '@nestjs/common';
import { ZxcvbnFactory } from '@zxcvbn-ts/core';
import { adjacencyGraphs, dictionary } from '@zxcvbn-ts/language-common';

export const PASSWORD_MIN = 12;
/** Bounds the hashing work a request can cause. */
export const PASSWORD_MAX = 256;
/** 0 to 4; below 3 a password is within reach of an offline attack on a leaked hash. */
const REQUIRED_SCORE = 3;

const estimator = new ZxcvbnFactory({
  graphs: adjacencyGraphs,
  dictionary,
  maxLength: 64, // estimating is slow for long input, and 64 characters are enough to judge
});

/** Length and guessability, with no rules about which characters to use. */
export function assertStrongPassword(password: string, email: string): void {
  const personal = [email, ...email.split(/[^a-z0-9]+/), 'digiprescriber'];
  if (
    [...password].length >= PASSWORD_MIN &&
    estimator.check(password, personal).score >= REQUIRED_SCORE
  ) {
    return;
  }
  throw new BadRequestException({
    statusCode: 400,
    code: 'WEAK_PASSWORD',
    message: `Use at least ${PASSWORD_MIN} characters that are hard to guess.`,
    fields: ['password'],
  });
}
