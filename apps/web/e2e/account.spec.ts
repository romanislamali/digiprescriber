import { randomBytes } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { type APIRequestContext, expect, type Page, test } from '@playwright/test';

const APP = process.env.E2E_ORIGIN ?? 'http://127.0.0.1:5173';
const INBOX = 'http://127.0.0.1:8025/api/v1';
const PASSWORD = 'synthetic horse battery';

async function linkFor(request: APIRequestContext, email: string): Promise<string> {
  let link = '';
  await expect(async () => {
    const response = await request.get(`${INBOX}/search`, { params: { query: `to:${email}` } });
    const { messages } = (await response.json()) as { messages: { ID: string }[] };
    const message = await request.get(`${INBOX}/message/${messages[0]?.ID}`);
    const { Text } = (await message.json()) as { Text: string };
    link = /http\S+#token=[\w-]{43}/.exec(Text)?.[0] ?? '';
    expect(link).not.toBe('');
  }).toPass({ timeout: 10_000 });
  return link;
}

async function createAccount(page: Page, request: APIRequestContext): Promise<string> {
  const email = `synthetic-${randomBytes(6).toString('hex')}@example.test`;
  await page.goto('/register');
  await page.getByLabel('ইমেইল').fill(email);
  await page.getByRole('button', { name: 'লিংক পাঠান' }).click();
  await expect(page.getByRole('status')).toContainText(email);

  await page.goto(await linkFor(request, email));
  await expect(page).toHaveURL(`${APP}/complete-registration`); // the token is gone
  await page.getByLabel('পাসওয়ার্ড', { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: 'অ্যাকাউন্ট খুলুন' }).click();
  await expect(page.getByText(email)).toBeVisible();
  return email;
}

let attacker: Server;
let attackerUrl: string;
test.beforeAll(async () => {
  // "localhost" and "127.0.0.1" are different sites to a browser.
  attacker = createServer((_, res) => {
    res.setHeader('Content-Type', 'text/html');
    res.end('<!doctype html><title>attacker</title>');
  });
  await new Promise<void>((resolve) => attacker.listen(0, 'localhost', resolve));
  attackerUrl = `http://localhost:${(attacker.address() as AddressInfo).port}/`;
});
test.afterAll(() => {
  attacker.close();
});

test('a doctor registers, signs out and signs in; another site cannot act for them', async ({
  page,
  request,
  context,
}) => {
  const problems: string[] = [];
  page.on('console', (message) => {
    // Browsers log every 401 as an error; asking "who is signed in?" returns one by design.
    if (message.type() === 'error' && !message.text().includes('401'))
      problems.push(message.text());
  });
  page.on('pageerror', (error) => problems.push(error.message));

  const email = await createAccount(page, request);

  await test.step('the session cookie is hardened and survives a reload', async () => {
    const [cookie] = await context.cookies();
    expect(cookie).toMatchObject({
      name: '__Host-digi_session',
      httpOnly: true,
      secure: true,
      sameSite: 'Strict',
      expires: -1,
    });
    expect(await page.evaluate(() => document.cookie)).toBe('');
    await page.reload();
    await expect(page.getByText(email)).toBeVisible();
  });

  await test.step('requests from another site are refused', async () => {
    const other = await context.newPage();
    const seen: { status: number; cookie: boolean }[] = [];
    other.on('response', async (response) => {
      if (!response.url().includes('/auth/sign-out')) return;
      const headers = await response.request().allHeaders();
      seen.push({ status: response.status(), cookie: 'cookie' in headers });
    });
    await other.goto(attackerUrl);
    await other.evaluate(
      async ([url, origin]) => {
        const attempt = (init: RequestInit) =>
          fetch(url, { method: 'POST', credentials: 'include', ...init }).catch(() => undefined);
        await attempt({ mode: 'no-cors', body: '{}' });
        await attempt({ body: '{}', headers: { 'Content-Type': 'application/json' } });
        await attempt({ mode: 'no-cors', body: '{}', headers: { Origin: origin } });
      },
      [`${APP}/api/v1/auth/sign-out`, APP] as const,
    );
    await other.evaluate((url) => {
      const form = document.createElement('form');
      Object.assign(form, { method: 'POST', action: url, enctype: 'text/plain' });
      document.body.append(form);
      form.submit();
    }, `${APP}/api/v1/auth/sign-out`);
    // Chrome also hides the refused fetch responses from this page; the form post shows in all.
    await expect.poll(() => seen.some(({ status }) => status === 403)).toBe(true);
    expect(seen.every(({ status, cookie }) => status >= 400 && !cookie)).toBe(true);
    await other.close();

    await page.reload();
    await expect(page.getByText(email)).toBeVisible(); // still signed in
  });

  await test.step('sign-out ends the session, and the password signs in again', async () => {
    await page.getByRole('button', { name: 'সাইন-আউট' }).click();
    await expect(page.getByRole('heading', { name: 'সাইন-ইন করুন' })).toBeVisible();
    expect(await context.cookies()).toEqual([]);

    await page.getByLabel('ইমেইল').fill(email);
    await page.getByLabel('পাসওয়ার্ড', { exact: true }).fill(PASSWORD);
    await page.getByRole('button', { name: 'সাইন-ইন', exact: true }).click();
    await expect(page.getByText(email)).toBeVisible();
  });

  expect(problems).toEqual([]);
});
