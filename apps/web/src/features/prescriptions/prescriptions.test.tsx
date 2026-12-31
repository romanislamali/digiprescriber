import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { App } from '../../app/App';
import { keepOnlyDraftsOf } from './draft-saver';

const text = {
  chiefComplaints: 'Synthetic complaint',
  history: '',
  examination: '',
  diagnosis: '',
  investigations: '',
  medicines: [] as object[],
  advice: '',
  followUp: '',
};
const patient = {
  id: 'p1',
  fullName: 'Karim Synthetic',
  sex: 'MALE',
  dateOfBirth: null,
  dateOfBirthIsEstimated: false,
  phone: null,
  version: 1,
};
const prescription = { id: 'd1', version: 1, startedAt: '2026-12-31T10:00:00Z', patient };
const user = { id: 'u', email: 'x@example.test' };

let replies: Record<string, [status: number, body: object | null]>;
const sent: { request: string; body: unknown }[] = [];
const bodies = (request: string) =>
  sent.filter((entry) => entry.request === request).map(({ body }) => body);

beforeEach(() => {
  localStorage.setItem('digi.language', 'en');
  sent.length = 0;
  replies = {
    'GET /auth/session': [200, { user, activeTenantId: 'w1' }],
    'GET /workspaces': [
      200,
      { workspaces: [{ id: 'w1', name: 'Chamber', displayName: 'Dr. S', roles: ['DOCTOR'] }] },
    ],
    'GET /patients/p1': [200, { patient }],
    'GET /patients/p1/prescriptions': [200, { prescriptions: [] }],
    'POST /consultations': [201, { prescriptionId: 'd1' }],
    'GET /prescriptions/d1': [200, { prescription: { ...prescription, content: text } }],
    'PUT /prescriptions/d1': [200, { version: 2 }],
    'POST /prescriptions/d1/discard': [204, null],
    'POST /auth/sign-out': [204, null],
  };
  vi.stubGlobal('fetch', (path: string, init?: RequestInit) => {
    const request = `${init?.method ?? 'GET'} ${path.replace('/api/v1', '')}`;
    sent.push({ request, body: init?.body ? JSON.parse(init.body as string) : null });
    const reply = replies[request];
    if (!reply) return Promise.reject(new TypeError(`unexpected ${request}`));
    return Promise.resolve(
      new Response(reply[1] && JSON.stringify(reply[1]), { status: reply[0] }),
    );
  });
});
afterEach(() => {
  cleanup();
  keepOnlyDraftsOf('nobody');
  vi.unstubAllGlobals();
});

function open(path: string) {
  window.history.replaceState(null, '', path);
  render(<App />);
}

it('starts a prescription from the patient and saves it when leaving the page', async () => {
  open('/patients/p1');
  await userEvent.click(await screen.findByRole('button', { name: 'New prescription' }));
  await userEvent.type(await screen.findByLabelText(/Diagnosis/), 'Synthetic');
  screen.getByText('Draft, not a valid prescription');
  expect(screen.getByLabelText(/Chief complaints/)).toHaveProperty('value', 'Synthetic complaint');
  expect(document.title).not.toContain('Karim');
  await userEvent.click(screen.getByRole('link', { name: 'Karim Synthetic' }));
  await screen.findByRole('button', { name: 'New prescription' });
  expect(bodies('POST /consultations')).toEqual([{ patientId: 'p1' }]);
  expect(bodies('PUT /prescriptions/d1')).toEqual([
    { ...text, diagnosis: 'Synthetic', version: 1 },
  ]);
});

it('adds, orders, removes and restores medicines from the keyboard', async () => {
  open('/prescriptions/d1');
  await userEvent.click(await screen.findByRole('button', { name: 'Add medicine' }));
  await userEvent.keyboard('First{Enter}Second{Enter}Third');
  const names = () =>
    screen.getAllByLabelText<HTMLInputElement>('Medicine name').map((input) => input.value);
  expect(names()).toEqual(['First', 'Second', 'Third']);

  await userEvent.click(screen.getByRole('button', { name: 'Medicine 3: Move up' }));
  expect(names()).toEqual(['First', 'Third', 'Second']);
  await userEvent.click(screen.getByRole('button', { name: 'Medicine 1: Remove' }));
  expect(names()).toEqual(['Third', 'Second']);
  await userEvent.click(screen.getByRole('button', { name: 'Undo' }));
  expect(names()).toEqual(['First', 'Third', 'Second']);

  const first = screen.getByRole('group', { name: 'Medicine 1' });
  await userEvent.click(within(first).getByRole('button', { name: 'More fields' }));
  await userEvent.type(within(first).getByLabelText('Route'), 'x');
  await userEvent.click(screen.getByRole('button', { name: 'Sign out' }));
  await waitFor(() => expect(sent.at(-1)?.request).toBe('POST /auth/sign-out'));
  // Signing out waits until the text is saved.
  const [saved] = bodies('PUT /prescriptions/d1') as [typeof text];
  expect(saved.medicines).toMatchObject([{ name: 'First', route: 'x' }, { name: 'Third' }, {}]);
});

it('returns to the unsaved text after the session ends and the same doctor signs in', async () => {
  open('/prescriptions/d1');
  await userEvent.type(await screen.findByLabelText(/Advice/), 'Precious');
  replies['PUT /prescriptions/d1'] = [401, { code: 'SIGN_IN_REQUIRED' }];
  await userEvent.type(await screen.findByLabelText('Email', {}, { timeout: 5000 }), user.email);
  screen.getByText(/last changes to a prescription draft are not saved/);
  expect(JSON.stringify({ ...localStorage, ...sessionStorage })).not.toContain('Precious');

  replies['POST /auth/sign-in'] = [200, { user }];
  replies['POST /workspaces/select'] = [200, { activeTenantId: 'w1' }];
  replies['PUT /prescriptions/d1'] = [200, { version: 2 }];
  await userEvent.type(screen.getByLabelText('Password'), 'synthetic');
  await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
  expect(await screen.findByLabelText(/Advice/)).toHaveProperty('value', 'Precious');
  await screen.findByText('Saved');
}, 15_000);

it('asks before discarding, then returns to the patient', async () => {
  open('/prescriptions/d1');
  await userEvent.click(await screen.findByRole('button', { name: 'Discard draft' }));
  expect(bodies('POST /prescriptions/d1/discard')).toEqual([]);
  await userEvent.click(screen.getByRole('button', { name: 'Yes, discard' }));
  await screen.findByRole('button', { name: 'New prescription' });
  expect(bodies('POST /prescriptions/d1/discard')).toEqual([{ version: 1 }]);
});

it('explains a draft that does not exist', async () => {
  replies['GET /prescriptions/d1'] = [404, {}];
  open('/prescriptions/d1');
  expect((await screen.findByRole('alert')).textContent).toMatch(/not found/);
});
