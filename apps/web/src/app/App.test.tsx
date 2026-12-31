import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from './App';

const user = { id: 'u1', email: 'synthetic@example.test' };
const session = { user, activeTenantId: null };
const workspace = {
  id: 'w1',
  name: 'Synthetic chamber',
  displayName: 'Dr. Synthetic',
  roles: ['TENANT_OWNER', 'DOCTOR'],
};
const TOKEN = 't'.repeat(43);

type Reply = [status: number, body?: object];
let replies: Record<string, Reply>;
const fetchStub = vi.fn((path: string, init?: RequestInit) => {
  const reply = replies[`${init?.method ?? 'GET'} ${path.replace(/^\/api\/v1\/(auth\/)?/, '')}`];
  if (!reply) return Promise.reject(new TypeError('failed'));
  const [status, body] = reply;
  return Promise.resolve(new Response(body ? JSON.stringify(body) : null, { status }));
});
const sent = (name: string) =>
  fetchStub.mock.calls
    .filter(([path, init]) => path.endsWith(name) && init?.method === 'POST')
    .map(([, init]) => JSON.parse(init?.body as string) as unknown);

function open(path: string) {
  window.history.replaceState(null, '', path);
  render(<App />);
}

beforeEach(() => {
  localStorage.setItem('digi.language', 'en');
  replies = {
    'GET session': [401, { code: 'SIGN_IN_REQUIRED' }],
    'GET workspaces': [200, { workspaces: [] }],
  };
  fetchStub.mockClear();
  vi.stubGlobal('fetch', fetchStub);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  localStorage.clear();
});

describe('sign-in', () => {
  it('sends visitors to sign-in, then to the start page, and back after sign-out', async () => {
    replies['POST sign-in'] = [200, { user }];
    replies['POST sign-out'] = [204];
    open('/');
    await userEvent.type(await screen.findByLabelText('Email'), ` ${user.email} `);
    await userEvent.type(screen.getByLabelText('Password'), 'synthetic horse battery');
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));

    await screen.findByRole('heading', { name: 'Set up your practice' });
    expect(sent('sign-in')).toEqual([{ email: user.email, password: 'synthetic horse battery' }]);

    await userEvent.click(screen.getByRole('button', { name: 'Sign out' }));
    await screen.findByRole('heading', { name: 'Sign in' });
  });

  it.each<[string, Reply | undefined, string]>([
    ['a refusal', [401, { code: 'SIGN_IN_FAILED' }], 'The email or password is not correct.'],
    [
      'a limit',
      [429, { code: 'TOO_MANY_ATTEMPTS', retryAfterSeconds: 601 }],
      'Too many attempts. Try again in 11 min.',
    ],
    ['an unexpected answer', [500, {}], 'Something went wrong. Try again shortly.'],
    [
      'a lost connection',
      undefined,
      'Cannot reach DigiPrescriber. Check your internet connection.',
    ],
  ])('explains %s', async (_, reply, message) => {
    if (reply) replies['POST sign-in'] = reply;
    open('/sign-in');
    await userEvent.type(await screen.findByLabelText('Email'), user.email);
    await userEvent.type(screen.getByLabelText('Password'), 'wrong');
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect((await screen.findByRole('alert')).textContent).toBe(message);
  });

  it('checks the form before sending, and links each error to its field', async () => {
    open('/sign-in');
    const email = await screen.findByLabelText('Email');
    await userEvent.type(email, 'not-an-email');
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));

    const error = await screen.findByText('Enter a valid email address.');
    expect(email.getAttribute('aria-invalid')).toBe('true');
    expect(email.getAttribute('aria-describedby')).toBe(error.id);
    expect(sent('sign-in')).toEqual([]);
  });

  it('offers a retry when the session cannot be checked, instead of signing the user out', async () => {
    replies = {};
    open('/');
    await screen.findByRole('alert');
    replies['GET session'] = [200, session];
    replies['GET workspaces'] = [200, { workspaces: [] }];
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await screen.findByRole('heading', { name: 'Set up your practice' });
  });
});

describe('registration', () => {
  it('asks for an email and says where the link was sent', async () => {
    replies['POST register'] = [202, { status: 'email_sent' }];
    open('/register');
    await userEvent.type(await screen.findByLabelText('Email'), user.email);
    await userEvent.click(screen.getByRole('button', { name: 'Send the link' }));
    expect((await screen.findByRole('status')).textContent).toContain(user.email);
  });

  it('completes with the token, which leaves the address bar immediately', async () => {
    replies['POST complete-registration'] = [200, { user }];
    open(`/complete-registration#token=${TOKEN}`);
    expect(window.location.hash).toBe('');
    await userEvent.type(await screen.findByLabelText('Password'), 'synthetic horse battery');
    await userEvent.click(screen.getByRole('button', { name: 'Create my account' }));

    await screen.findByRole('heading', { name: 'Set up your practice' });
    expect(sent('complete-registration')).toEqual([
      { token: TOKEN, password: 'synthetic horse battery' },
    ]);
    expect(window.location.pathname).toBe('/');
  });

  it('offers a new link when the link is missing or refused', async () => {
    open('/complete-registration');
    await screen.findByRole('link', { name: 'Request a new link' });
    cleanup();

    replies['POST complete-registration'] = [400, { code: 'INVALID_LINK' }];
    open(`/complete-registration#token=${TOKEN}`);
    await userEvent.type(await screen.findByLabelText('Password'), 'synthetic horse battery');
    await userEvent.click(screen.getByRole('button', { name: 'Create my account' }));
    await screen.findByRole('link', { name: 'Request a new link' });
  });
});

describe('password reset', () => {
  it('asks for an email', async () => {
    replies['POST request-password-reset'] = [202, { status: 'email_sent' }];
    open('/sign-in');
    await userEvent.click(await screen.findByRole('link', { name: 'Forgot your password?' }));
    await userEvent.type(await screen.findByLabelText('Email'), user.email);
    await userEvent.click(screen.getByRole('button', { name: 'Send the link' }));
    expect((await screen.findByRole('status')).textContent).toContain(user.email);
  });

  it('returns to sign-in afterwards, even if somebody was signed in here', async () => {
    replies['GET session'] = [200, session];
    replies['POST reset-password'] = [204];
    open(`/reset-password#token=${TOKEN}`);
    await userEvent.type(await screen.findByLabelText('Password'), 'synthetic horse battery');
    await userEvent.click(screen.getByRole('button', { name: 'Change password' }));
    await screen.findByText('Your password was changed. Sign in with the new one.');
    expect(window.location.pathname).toBe('/sign-in');
  });
});

describe('workspace', () => {
  beforeEach(() => {
    replies['GET session'] = [200, session];
  });

  it('is created before anything else, and then opens', async () => {
    replies['POST workspaces'] = [201, { workspace }];
    open('/');
    await userEvent.click(await screen.findByRole('button', { name: 'Create workspace' }));
    expect(await screen.findAllByText('Fill in this field.')).toHaveLength(2);

    await userEvent.type(screen.getByLabelText('Your name'), workspace.displayName);
    await userEvent.type(screen.getByLabelText('Chamber or practice name'), workspace.name);
    await userEvent.click(screen.getByRole('button', { name: 'Create workspace' }));
    await screen.findByRole('heading', { name: 'Welcome, Dr. Synthetic' });
    expect(sent('workspaces')).toEqual([
      { displayName: workspace.displayName, name: workspace.name },
    ]);
  });

  it('is selected automatically when there is only one', async () => {
    replies['GET workspaces'] = [200, { workspaces: [workspace] }];
    replies['POST workspaces/select'] = [204];
    open('/');
    await screen.findByRole('heading', { name: 'Welcome, Dr. Synthetic' });
    expect(sent('workspaces/select')).toEqual([{ id: 'w1' }]);
  });

  it('is chosen by the user when there are several', async () => {
    const other = { ...workspace, id: 'w2', name: 'Other chamber', displayName: 'Dr. Other' };
    replies['GET workspaces'] = [200, { workspaces: [workspace, other] }];
    replies['POST workspaces/select'] = [204];
    open('/');
    await userEvent.click(await screen.findByRole('button', { name: 'Other chamber' }));
    await screen.findByRole('heading', { name: 'Welcome, Dr. Other' });
  });

  it('can be chosen again after the selection failed', async () => {
    replies['GET workspaces'] = [200, { workspaces: [workspace] }];
    replies['POST workspaces/select'] = [500, {}];
    open('/');
    await screen.findByRole('alert');
    replies['POST workspaces/select'] = [204];
    await userEvent.click(screen.getByRole('button', { name: workspace.name }));
    await screen.findByRole('heading', { name: 'Welcome, Dr. Synthetic' });
  });
});

it('is in Bangla by default and remembers the chosen language', async () => {
  localStorage.clear();
  open('/sign-in');
  await screen.findByRole('heading', { name: 'সাইন-ইন করুন' });
  expect(document.documentElement.lang).toBe('bn');
  await userEvent.click(screen.getByRole('button', { name: 'English' }));
  await screen.findByRole('heading', { name: 'Sign in' });
  await waitFor(() => expect(document.documentElement.lang).toBe('en'));
  expect(localStorage.getItem('digi.language')).toBe('en');
});
