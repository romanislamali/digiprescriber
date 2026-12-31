import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DraftSaver,
  getFailingDraft,
  hasUnsavedDrafts,
  keepOnlyDraftsOf,
  unsavedDraft,
} from './draft-saver';
import type { Draft, DraftContent } from './prescriptions';

const content: DraftContent = {
  chiefComplaints: '',
  history: '',
  examination: '',
  diagnosis: '',
  investigations: '',
  medicines: [],
  advice: '',
  followUp: '',
};
const draft = { id: 'd1', version: 1, startedAt: '', content } as unknown as Draft;

/** Each request waits until the test answers it. */
interface Call {
  method: string;
  body: Partial<DraftContent> & { version: number };
  answer: (status: number, body?: object) => Promise<void>;
  lose: () => Promise<void>;
}
let calls: Call[];
const settled = () => vi.advanceTimersByTimeAsync(0);

const onSessionEnd = vi.fn();
let saver: DraftSaver;

beforeEach(() => {
  vi.useFakeTimers();
  calls = [];
  vi.stubGlobal('fetch', (_path: string, init?: RequestInit) => {
    return new Promise<Response>((resolve, reject) => {
      calls.push({
        method: init?.method ?? 'GET',
        body: init?.body ? (JSON.parse(init.body as string) as Call['body']) : { version: 0 },
        answer: (status, body) => {
          resolve(new Response(status === 204 ? null : JSON.stringify(body ?? {}), { status }));
          return settled().then(() => undefined);
        },
        lose: () => {
          reject(new TypeError('network'));
          return settled().then(() => undefined);
        },
      });
    });
  });
  saver = new DraftSaver(draft, 'u1', onSessionEnd);
});
afterEach(() => {
  keepOnlyDraftsOf('nobody');
  onSessionEnd.mockReset();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms);
const status = () => saver.getState().status;
const sent = () => calls.map(({ body }) => [body.version, body.advice]);

describe('autosave', () => {
  it('waits for a pause, then sends the latest text once', async () => {
    saver.change({ advice: 'a' });
    await wait(2000);
    saver.change({ advice: 'ab' });
    await wait(2000);
    expect(calls).toHaveLength(0);
    expect(hasUnsavedDrafts()).toBe(true);
    await wait(1000);
    expect(sent()).toEqual([[1, 'ab']]);
    await calls[0]?.answer(200, { version: 2 });
    expect(status()).toBe('saved');
    expect(hasUnsavedDrafts()).toBe(false);
    await wait(60_000);
    expect(calls).toHaveLength(1);
  });

  it('saves at least every 15 seconds during constant typing', async () => {
    for (let second = 0; second < 16; second++) {
      saver.change({ advice: `${second}` });
      await wait(1000);
    }
    expect(calls).toHaveLength(1);
  });

  it('runs one save at a time and sends later text with the new version', async () => {
    saver.change({ advice: 'first' });
    await wait(3000);
    saver.change({ advice: 'second' });
    saver.flush();
    await wait(30_000);
    expect(calls).toHaveLength(1);
    expect(status()).toBe('saving');
    await calls[0]?.answer(200, { version: 2 });
    expect(sent()).toEqual([
      [1, 'first'],
      [2, 'second'],
    ]);
    await calls[1]?.answer(200, { version: 3 });
    expect(status()).toBe('saved');
  });
});

describe('failures', () => {
  it('repeats exactly what was sent when the answer was lost, then sends newer text', async () => {
    saver.change({ advice: 'first' });
    await wait(3000);
    await calls[0]?.lose();
    expect(status()).toBe('failed');
    expect(getFailingDraft()).toBe(saver);
    saver.change({ advice: 'second' });
    await wait(10_000);
    expect(sent().at(-1)).toEqual([1, 'first']);
    await calls[1]?.answer(200, { version: 2 });
    await wait(3000);
    expect(sent().at(-1)).toEqual([2, 'second']);
  });

  it('retries by itself after a server error', async () => {
    saver.change({ advice: 'a' });
    await wait(3000);
    await calls[0]?.answer(503, { code: 'AUDIT_UNAVAILABLE' });
    await wait(10_000);
    expect(calls).toHaveLength(2);
  });

  it('sends corrected text, not the refused one', async () => {
    saver.change({ advice: 'refused' });
    await wait(3000);
    await calls[0]?.answer(400, { code: 'INVALID_INPUT' });
    await wait(60_000);
    expect(calls).toHaveLength(1);
    saver.change({ advice: 'corrected' });
    await wait(3000);
    expect(sent().at(-1)).toEqual([1, 'corrected']);
  });

  it('keeps the text when the session ends, for the same person only', async () => {
    saver.change({ advice: 'kept' });
    await wait(3000);
    await calls[0]?.answer(401, { code: 'SIGN_IN_REQUIRED' });
    expect(onSessionEnd).toHaveBeenCalledOnce();
    expect(unsavedDraft('u1', 'd1')).toBe(saver);
    expect(unsavedDraft('u2', 'd1')).toBeNull();
    keepOnlyDraftsOf('u1');
    expect(unsavedDraft('u1')?.getState().content.advice).toBe('kept');
    keepOnlyDraftsOf('u2');
    expect(hasUnsavedDrafts()).toBe(false);
    saver.flush();
    await wait(60_000);
    expect(calls).toHaveLength(1); // never sent in somebody else's session
  });
});

describe('a draft changed elsewhere', () => {
  const conflict = async () => {
    saver.change({ advice: 'mine' });
    await wait(3000);
    await calls[0]?.answer(409, { code: 'STALE_VERSION' });
    const theirs = { ...draft, version: 5, content: { ...content, advice: 'theirs' } };
    await calls[1]?.answer(200, { prescription: theirs });
    expect(status()).toBe('conflict');
  };

  it('saves nothing until the doctor chooses', async () => {
    await conflict();
    saver.change({ advice: 'mine, longer' });
    saver.flush();
    await wait(60_000);
    expect(calls).toHaveLength(2);
    expect(status()).toBe('conflict');
  });

  it('can keep this text', async () => {
    await conflict();
    saver.resolve('mine');
    expect(sent().at(-1)).toEqual([5, 'mine']);
  });

  it('can take the other text', async () => {
    await conflict();
    saver.resolve('theirs');
    await wait(60_000);
    expect(saver.getState()).toMatchObject({ status: 'saved', content: { advice: 'theirs' } });
    expect(calls).toHaveLength(2);
    expect(hasUnsavedDrafts()).toBe(false);
  });
});

describe('discarding', () => {
  it('waits for a running save, uses its version, and saves nothing afterwards', async () => {
    saver.change({ advice: 'a' });
    await wait(3000);
    const done = saver.discard();
    saver.change({ advice: 'too late' });
    expect(calls).toHaveLength(1);
    await calls[0]?.answer(200, { version: 2 });
    expect(calls[1]).toMatchObject({ method: 'POST', body: { version: 2 } });
    await calls[1]?.answer(204);
    await done;
    await wait(60_000);
    expect(calls).toHaveLength(2);
    expect(hasUnsavedDrafts()).toBe(false);
  });

  it('accepts that the draft is already gone, and keeps the text after other failures', async () => {
    saver.change({ advice: 'a' });
    const failed = saver.discard().catch((error: unknown) => error);
    await settled();
    await calls[0]?.lose();
    expect(await failed).toMatchObject({ code: 'NETWORK' });
    expect(unsavedDraft('u1', 'd1')).toBe(saver);
    const done = saver.discard();
    await settled();
    await calls.at(-1)?.answer(404);
    await done;
    expect(hasUnsavedDrafts()).toBe(false);
  });
});
