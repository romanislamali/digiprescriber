/** A refusal the API explained, or `status` 0 when it could not be reached. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    readonly retryAfterSeconds: number | null = null,
  ) {
    super(code);
    this.name = 'ApiError';
  }
}

async function send(path: string, init?: RequestInit): Promise<unknown> {
  let response: Response;
  try {
    response = await fetch(`/api/v1${path}`, { credentials: 'same-origin', ...init });
  } catch {
    throw new ApiError(0, 'NETWORK');
  }
  if (response.status === 204) return null;
  const body: unknown = await response.json().catch(() => null);
  if (response.ok) return body;
  const details = (body ?? {}) as { code?: unknown; retryAfterSeconds?: unknown };
  throw new ApiError(
    response.status,
    typeof details.code === 'string' ? details.code : 'UNKNOWN',
    typeof details.retryAfterSeconds === 'number' ? details.retryAfterSeconds : null,
  );
}

export const api = {
  get: <T>(path: string) => send(path) as Promise<T>,
  /** The API accepts JSON only, even when there is nothing to send. */
  post: <T>(path: string, body: object = {}) =>
    send(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }) as Promise<T>,
};
