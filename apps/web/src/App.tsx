import { useEffect, useState } from 'react';

type ApiStatus = 'checking' | 'ready' | 'unavailable';

const statusText: Record<ApiStatus, string> = {
  checking: 'Checking the API…',
  ready: 'API and database are ready.',
  unavailable: 'API or database is unavailable.',
};

/** Placeholder shell: proves the web → API → database path works in development. */
export function App() {
  const [status, setStatus] = useState<ApiStatus>('checking');

  useEffect(() => {
    const controller = new AbortController();
    fetch('/health/ready', { signal: controller.signal })
      .then((response) => setStatus(response.ok ? 'ready' : 'unavailable'))
      .catch(() => {
        if (!controller.signal.aborted) setStatus('unavailable');
      });
    return () => controller.abort();
  }, []);

  return (
    <main className="mx-auto max-w-xl p-8">
      <h1 className="text-2xl font-semibold">DigiPrescriber</h1>
      <p role="status" className="mt-2 text-slate-600">
        {statusText[status]}
      </p>
    </main>
  );
}
