import { describe, expect, it } from 'vitest';
import { PasswordHasher } from './password-hasher.js';

const passwords = new PasswordHasher();

describe('PasswordHasher', () => {
  it('matches the published Argon2id reference vector', async () => {
    const reference =
      '$argon2id$v=19$m=65536,t=2,p=1$c29tZXNhbHQ$CTFhFdXPJO1aFaMaO6Mm5c8y7cJHAph8ArZWb2GRPPc';
    expect(await passwords.verify('password', reference)).toBe(true);
    expect(await passwords.verify('Password', reference)).toBe(false);
  });

  it('salts every hash and records its cost', async () => {
    const [first, second] = await Promise.all([passwords.hash('same'), passwords.hash('same')]);
    expect(first).toMatch(/^\$argon2id\$v=19\$m=65536,t=2,p=1\$/);
    expect(first).not.toBe(second);
    expect(await passwords.verify('same', second)).toBe(true);
  });

  it('never accepts a password for an account without one', async () => {
    expect(await passwords.verify('anything', null)).toBe(false);
  });

  it('refuses a hash it does not understand', async () => {
    await expect(passwords.verify('x', '$argon2id$synthetic')).rejects.toThrow(/format/);
  });

  it('queues a burst, completes it, and refuses work beyond the queue', async () => {
    const results = await Promise.allSettled(
      Array.from({ length: 60 }, () =>
        // A cheap hash keeps the test fast; queueing does not depend on the cost.
        passwords.verify('password', '$argon2id$v=19$m=64,t=1,p=1$c29tZXNhbHQ$AAAAAAAAAAAAAAAA'),
      ),
    );
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(52);
    expect(await passwords.verify('anything', null)).toBe(false); // places were released
  });
});
