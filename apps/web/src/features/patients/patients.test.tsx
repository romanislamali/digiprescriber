import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../../app/App';
import { ageOn } from './age';
import type { Patient } from './patients';

const workspace = { id: 'w1', name: 'Chamber', displayName: 'Dr. Synthetic', roles: ['DOCTOR'] };
const patient: Patient = {
  id: 'p1',
  fullName: 'Karim Synthetic',
  sex: 'MALE',
  dateOfBirth: null,
  dateOfBirthIsEstimated: false,
  phone: '01712345678',
  version: 3,
};

type Reply = [status: number, body: object];
let replies: Record<string, Reply | ((body: unknown) => Reply)>;
const sent: { request: string; body: unknown }[] = [];
const fetchStub = vi.fn((path: string, init?: RequestInit) => {
  const request = `${init?.method ?? 'GET'} ${path.replace('/api/v1', '')}`;
  const body = init?.body ? (JSON.parse(init.body as string) as unknown) : null;
  sent.push({ request, body });
  const reply = replies[request];
  if (!reply) return Promise.reject(new TypeError(`unexpected ${request}`));
  const [status, answer] = typeof reply === 'function' ? reply(body) : reply;
  return Promise.resolve(new Response(JSON.stringify(answer), { status }));
});
const bodies = (request: string) =>
  sent.filter((entry) => entry.request === request).map(({ body }) => body);

function open(path: string) {
  window.history.replaceState(null, '', path);
  render(<App />);
}

beforeEach(() => {
  localStorage.setItem('digi.language', 'en');
  sent.length = 0;
  replies = {
    'GET /auth/session': [
      200,
      { user: { id: 'u', email: 'x@example.test' }, activeTenantId: 'w1' },
    ],
    'GET /workspaces': [200, { workspaces: [workspace] }],
    'POST /patients/search': [200, { patients: [patient], hasMore: false }],
    'GET /patients/p1': [200, { patient }],
  };
  vi.stubGlobal('fetch', fetchStub);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  localStorage.clear();
});

it.each([
  ['1986-06-16', { years: 39, months: 11 }],
  ['1986-06-15', { years: 40, months: 0 }],
  ['2026-06-20', { years: 0, months: 0 }],
])('counts the age of someone born on %s', (birthDate, age) => {
  expect(ageOn(birthDate, new Date(2026, 5, 15))).toEqual(age);
});

describe('patient list', () => {
  it('searches after a pause in typing, and keeps the text out of the address', async () => {
    open('/patients');
    await screen.findByRole('link', { name: /Karim Synthetic/ });
    await userEvent.type(screen.getByLabelText('Search by name or phone'), 'karim');
    await waitFor(() =>
      expect(bodies('POST /patients/search')).toEqual([{ query: '' }, { query: 'karim' }]),
    );
    expect(window.location.href).not.toContain('karim');
  });

  it('loads the next page after the last patient shown', async () => {
    const second = { ...patient, id: 'p2', fullName: 'Rahima Synthetic' };
    replies['POST /patients/search'] = (body) =>
      (body as { after?: string }).after === 'p1'
        ? [200, { patients: [second], hasMore: false }]
        : [200, { patients: [patient], hasMore: true }];
    open('/patients');
    await userEvent.click(await screen.findByRole('button', { name: 'Show more' }));
    await screen.findByRole('link', { name: /Rahima Synthetic/ });
    expect(screen.getAllByRole('link', { name: /Synthetic/ })).toHaveLength(2);
    expect(screen.queryByRole('button', { name: 'Show more' })).toBeNull();
  });

  it('returns to sign-in when the session has ended', async () => {
    replies['POST /patients/search'] = [401, { code: 'SIGN_IN_REQUIRED' }];
    open('/patients');
    await screen.findByRole('heading', { name: 'Sign in' });
    expect(screen.queryByText(/Karim/)).toBeNull();
  });
});

describe('new patient', () => {
  it('needs only a name, and accepts Bangla digits', async () => {
    replies['POST /patients'] = [201, { patient }];
    open('/patients/new');
    await userEvent.type(await screen.findByLabelText('Full name'), ' Karim Synthetic ');
    await userEvent.click(screen.getByLabelText('Male'));
    await userEvent.type(screen.getByLabelText('Years'), '৪০');
    await userEvent.click(screen.getByRole('button', { name: 'Save patient' }));

    await screen.findByRole('heading', { name: 'Karim Synthetic' });
    expect(bodies('POST /patients')).toEqual([
      {
        fullName: 'Karim Synthetic',
        sex: 'MALE',
        birth: { kind: 'age', years: 40 },
        phone: null,
        confirmedNotDuplicate: false,
      },
    ]);
    expect(window.location.pathname).toBe('/patients/p1');
    expect(document.title).not.toContain('Karim');
  });

  it('explains what is missing', async () => {
    open('/patients/new');
    await userEvent.type(await screen.findByLabelText('Years'), '200');
    await userEvent.type(screen.getByLabelText('Phone (optional)'), 'none');
    await userEvent.click(screen.getByRole('button', { name: 'Save patient' }));
    await screen.findByText('Fill in this field.');
    screen.getByText('Enter an age up to 130 years.');
    screen.getByText('Enter a valid phone number, or leave it empty.');
    expect(bodies('POST /patients')).toEqual([]);
  });

  it('warns about similar patients and lets the doctor decide', async () => {
    replies['POST /patients'] = (body) =>
      (body as { confirmedNotDuplicate: boolean }).confirmedNotDuplicate
        ? [201, { patient }]
        : [409, { code: 'POSSIBLE_DUPLICATE', patients: [{ ...patient, id: 'p9' }] }];
    open('/patients/new');
    await userEvent.type(await screen.findByLabelText('Full name'), 'Karim Synthetic');
    await userEvent.click(screen.getByLabelText('Not known'));
    await userEvent.click(screen.getByRole('button', { name: 'Save patient' }));

    const link = await screen.findByRole('link', { name: 'Karim Synthetic' });
    expect(link.getAttribute('href')).toBe('/patients/p9');
    await userEvent.click(
      screen.getByRole('button', { name: 'No, add Karim Synthetic as a new patient' }),
    );
    await screen.findByRole('link', { name: 'Edit details' });
    expect(bodies('POST /patients')).toHaveLength(2);
  });
});

describe('editing a patient', () => {
  it('sends the version it started from, and explains a conflict', async () => {
    replies['PUT /patients/p1'] = [409, { code: 'STALE_VERSION' }];
    open('/patients/p1/edit');
    const phone = await screen.findByLabelText('Phone (optional)');
    await userEvent.clear(phone);
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    expect((await screen.findByRole('alert')).textContent).toContain('Someone changed this record');
    expect(bodies('PUT /patients/p1')).toEqual([
      { fullName: 'Karim Synthetic', sex: 'MALE', birth: null, phone: null, version: 3 },
    ]);
  });

  it('says so when the patient does not exist', async () => {
    replies['GET /patients/p1'] = [404, {}];
    open('/patients/p1');
    expect((await screen.findByRole('alert')).textContent).toBe('This patient was not found.');
  });
});
