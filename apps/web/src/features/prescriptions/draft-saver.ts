import { api, ApiError } from '../../lib/api';
import { type Draft, type DraftContent, fetchDraft } from './prescriptions';

const PAUSE_MS = 3_000;
/** Somebody who never pauses still gets a save this often. */
const LONGEST_WAIT_MS = 15_000;
const RETRY_MS = 10_000;

export type SaveStatus = 'saved' | 'waiting' | 'saving' | 'failed' | 'conflict';
export interface SaverState {
  content: DraftContent;
  status: SaveStatus;
  error: unknown;
  /** In a conflict: what the server has now. */
  theirs: Draft | null;
}

/**
 * Saves one draft while it is being written. It lives outside the page, so text that is not saved
 * yet survives moving to another page or signing in again. It is kept in memory only, never in
 * browser storage, and is lost when the tab closes.
 */
export class DraftSaver {
  private state: SaverState;
  private version: number;
  private saved: DraftContent;
  /** Sent, but no answer yet. Repeated unchanged, so the server can recognise it. */
  private unconfirmed: { content: DraftContent; version: number } | null = null;
  private running: Promise<void> | null = null;
  private urgent = false;
  private closed = false;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private waitingSince: number | null = null;
  private readonly listeners = new Set<() => void>();

  constructor(
    readonly draft: Draft,
    readonly userId: string,
    private readonly onSessionEnd: () => void,
  ) {
    this.version = draft.version;
    this.saved = draft.content;
    this.state = { content: draft.content, status: 'saved', error: null, theirs: null };
  }

  readonly getState = () => this.state;
  readonly subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };

  change(change: Partial<DraftContent>): void {
    if (this.closed) return;
    const { status } = this.state;
    this.update({
      content: { ...this.state.content, ...change },
      status: status === 'saved' ? 'waiting' : status,
    });
    this.schedule();
  }

  /** Saves now instead of waiting for a pause. */
  flush(): void {
    this.urgent = true;
    this.run();
  }

  /** Ends a conflict. "mine" replaces the other text with this one; "theirs" does the opposite. */
  resolve(choice: 'mine' | 'theirs'): void {
    const { theirs } = this.state;
    if (this.state.status !== 'conflict' || !theirs) return;
    this.version = theirs.version;
    this.saved = theirs.content;
    const content = choice === 'mine' ? this.state.content : theirs.content;
    this.update({ content, status: this.isDirty(content) ? 'waiting' : 'saved', theirs: null });
    this.flush();
  }

  /** Saves now and waits for the answer, whatever it is. */
  async settle(): Promise<void> {
    this.flush();
    while (this.running) await this.running;
  }

  async discard(): Promise<void> {
    clearTimeout(this.timer);
    this.closed = true;
    try {
      await this.running;
      await api.post(`/prescriptions/${this.draft.id}/discard`, { version: this.version });
    } catch (error) {
      const alreadyGone = error instanceof ApiError && error.status === 404;
      if (!alreadyGone) {
        this.closed = false;
        this.update({});
        if (isStale(error)) await this.enterConflict(error);
        else if (needsSignIn(error)) this.onSessionEnd();
        else if (this.isDirty()) this.schedule();
        throw error;
      }
    }
    unsaved.delete(this.draft.id);
    changed();
  }

  /** Stops for good. Used when somebody else signs in. */
  forget(): void {
    this.closed = true;
    clearTimeout(this.timer);
  }

  private isDirty(content = this.state.content): boolean {
    return content !== this.saved;
  }

  private schedule(delay?: number): void {
    if (this.closed || this.running || this.state.status === 'conflict') return;
    clearTimeout(this.timer);
    this.waitingSince ??= Date.now();
    const longest = Math.max(0, this.waitingSince + LONGEST_WAIT_MS - Date.now());
    this.timer = setTimeout(() => this.run(), delay ?? Math.min(PAUSE_MS, longest));
  }

  private run(): void {
    if (this.closed || this.running || this.state.status === 'conflict' || !this.isDirty()) return;
    clearTimeout(this.timer);
    this.waitingSince = null;
    this.urgent = false;
    this.running = this.save().then((next) => {
      this.running = null;
      if (next === 'again' && this.isDirty()) {
        if (this.urgent) this.run();
        else this.schedule();
      } else if (next === 'retry') this.schedule(RETRY_MS);
    });
  }

  private async save(): Promise<'again' | 'retry' | 'stop'> {
    const attempt = (this.unconfirmed ??= { content: this.state.content, version: this.version });
    this.update({ status: 'saving' });
    try {
      const { version } = await api.put<{ version: number }>(`/prescriptions/${this.draft.id}`, {
        ...attempt.content,
        version: attempt.version,
      });
      this.unconfirmed = null;
      this.version = version;
      this.saved = attempt.content;
      this.update({ status: this.isDirty() ? 'waiting' : 'saved', error: null });
      return 'again';
    } catch (error) {
      const status = error instanceof ApiError ? error.status : 0;
      const noAnswer = status === 0 || status >= 500;
      if (!noAnswer) this.unconfirmed = null;
      if (isStale(error)) {
        await this.enterConflict(error);
        return 'stop';
      }
      this.update({ status: 'failed', error });
      if (needsSignIn(error)) this.onSessionEnd();
      return noAnswer ? 'retry' : 'stop';
    }
  }

  private async enterConflict(error: unknown): Promise<void> {
    try {
      this.update({ status: 'conflict', error, theirs: await fetchDraft(this.draft.id) });
    } catch (loadError) {
      this.update({ status: 'failed', error: loadError });
      if (needsSignIn(loadError)) this.onSessionEnd();
    }
  }

  private update(change: Partial<SaverState>): void {
    this.state = { ...this.state, ...change };
    if (this.closed) return;
    if (this.isDirty()) unsaved.set(this.draft.id, this);
    else unsaved.delete(this.draft.id);
    this.listeners.forEach((listener) => listener());
    changed();
  }
}

const isStale = (error: unknown) => error instanceof ApiError && error.code === 'STALE_VERSION';
const needsSignIn = (error: unknown) =>
  error instanceof ApiError && error.code === 'SIGN_IN_REQUIRED';

// ---- Every draft in this tab with text that is not saved yet.

const unsaved = new Map<string, DraftSaver>();
let failing: DraftSaver | null = null;
const failingListeners = new Set<() => void>();
const warnBeforeClosing = (event: BeforeUnloadEvent) => event.preventDefault();

function changed(): void {
  if (unsaved.size > 0) window.addEventListener('beforeunload', warnBeforeClosing);
  else window.removeEventListener('beforeunload', warnBeforeClosing);
  failing =
    [...unsaved.values()].find((saver) =>
      ['failed', 'conflict'].includes(saver.getState().status),
    ) ?? null;
  failingListeners.forEach((listener) => listener());
}

/** Only for the person who wrote it. */
export function unsavedDraft(userId: string | undefined, id?: string): DraftSaver | null {
  const savers = id === undefined ? [...unsaved.values()] : [unsaved.get(id)];
  return savers.find((saver) => saver?.userId === userId) ?? null;
}

export const hasUnsavedDrafts = () => unsaved.size > 0;

/** Before signing out, while the session can still save. */
export const saveUnsavedDrafts = () =>
  Promise.all([...unsaved.values()].map((saver) => saver.settle()));

/** Called when somebody signs in: text written by anybody else is dropped. */
export function keepOnlyDraftsOf(userId: string): void {
  for (const [id, saver] of unsaved) {
    if (saver.userId === userId) continue;
    saver.forget();
    unsaved.delete(id);
  }
  changed();
}

/** The first draft that could not be saved, for a notice on other pages. */
export const getFailingDraft = () => failing;
export const subscribeToFailingDraft = (listener: () => void) => {
  failingListeners.add(listener);
  return () => void failingListeners.delete(listener);
};
