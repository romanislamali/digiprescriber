import { randomBytes } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { type APIRequestContext, expect, type Page, test } from '@playwright/test';

const APP = process.env.E2E_ORIGIN ?? 'http://127.0.0.1:5173';
const INBOX = 'http://127.0.0.1:8025/api/v1';
const PASSWORD = 'synthetic horse battery';

/** The newest link sent to this address for the given page. */
async function linkFor(
  request: APIRequestContext,
  email: string,
  path = 'complete-registration',
): Promise<string> {
  let link = '';
  await expect(async () => {
    const response = await request.get(`${INBOX}/search`, { params: { query: `to:${email}` } });
    const { messages } = (await response.json()) as { messages: { ID: string }[] };
    const message = await request.get(`${INBOX}/message/${messages[0]?.ID}`);
    const { Text } = (await message.json()) as { Text: string };
    link = new RegExp(`http\\S+/${path}#token=[\\w-]{43}`).exec(Text)?.[0] ?? '';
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
    // Browsers log refused requests as errors. Two kinds are part of this test: 401 without a
    // session, and 409 for a draft changed in two tabs.
    if (message.type() === 'error' && !/\b(401|409)\b/.test(message.text()))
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

  await test.step('a workspace is created, and is selected again after signing in', async () => {
    await page.getByLabel('আপনার নাম').fill('ডা. সিনথেটিক');
    await page.getByLabel('চেম্বার বা প্র্যাকটিসের নাম').fill('সিনথেটিক চেম্বার');
    await page.getByRole('button', { name: 'ওয়ার্কস্পেস তৈরি করুন' }).click();
    await expect(page.getByRole('heading', { name: 'স্বাগতম, ডা. সিনথেটিক' })).toBeVisible();
  });

  await test.step('a patient is added, found, and edited', async () => {
    await page.getByRole('navigation').getByRole('link', { name: 'রোগী' }).click();
    await page.getByRole('link', { name: 'নতুন রোগী' }).click();
    await page.getByLabel('পুরো নাম').fill('করিম সিনথেটিক');
    await page.getByLabel('পুরুষ').check();
    await page.getByLabel('বছর').fill('৪০');
    await page.getByLabel('ফোন').fill('০১৭১২-৩৪৫৬৭৮');
    await page.getByRole('button', { name: 'রোগী সংরক্ষণ করুন' }).click();
    await expect(page.getByRole('heading', { name: 'করিম সিনথেটিক' })).toBeVisible();
    await expect(page.getByText('আনুমানিক ৪০ বছর')).toBeVisible();

    await page.getByRole('link', { name: 'তথ্য সম্পাদনা' }).click();
    await page.getByLabel('পুরো নাম').fill('করিম হাসান সিনথেটিক');
    await page.getByRole('button', { name: 'পরিবর্তন সংরক্ষণ করুন' }).click();
    await expect(page.getByRole('heading', { name: 'করিম হাসান সিনথেটিক' })).toBeVisible();

    await page.getByRole('link', { name: 'সব রোগী' }).click();
    const search = page.getByLabel('নাম বা ফোন নম্বর দিয়ে খুঁজুন');
    await search.fill('কেউ নেই');
    await expect(page.getByText('এই খোঁজে কোনো রোগী পাওয়া যায়নি।')).toBeVisible();
    await search.fill('345678');
    await expect(page.getByRole('link', { name: 'করিম হাসান সিনথেটিক' })).toBeVisible();
    expect(page.url()).toBe(`${APP}/patients`);
    await page.getByRole('navigation').getByRole('link', { name: 'ড্যাশবোর্ড' }).click();
  });

  await test.step('a prescription draft saves itself and survives two tabs and a lost session', async () => {
    await page.getByRole('navigation').getByRole('link', { name: 'রোগী' }).click();
    await page.getByRole('link', { name: 'করিম হাসান সিনথেটিক' }).click();
    await page.getByRole('button', { name: 'নতুন প্রেসক্রিপশন' }).click();
    await expect(page.getByText('খসড়া, বৈধ প্রেসক্রিপশন নয়')).toBeVisible();
    const saved = page.getByText('সেভ হয়েছে', { exact: true });

    await page.getByLabel('রোগনির্ণয়').fill('কাল্পনিক রোগ');
    await page.getByRole('button', { name: 'ওষুধ যোগ করুন' }).click();
    await page.keyboard.type('কাল্পনিক ওষুধ');
    // The list is not part of the repository, so the answer is made up. The request is real.
    await page.route('**/api/v1/medicines/search', async (route) => {
      expect((await route.fetch()).status()).toBe(200);
      const product = {
        id: '00000000-0000-7000-8000-000000000001',
        name: 'Zeba',
        genericName: 'Examplol',
        strength: '500 mg',
        form: 'Tablet',
        company: 'Synthetic Ltd.',
      };
      const list = { credit: 'x', fetchedAt: '2026-12-31T00:00:00Z', reviewed: false };
      await route.fulfill({ json: { medicines: [product], hasMore: false, list } });
    });
    await page.getByLabel('ওষুধের নাম').fill('zeba');
    await expect(page.getByRole('option', { name: 'Zeba 500 mg' })).toBeVisible();
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    await expect(page.getByLabel('জেনেরিক নাম')).toHaveValue('Examplol');
    await page.keyboard.type('১+০+১'); // the focus moved on to the frequency
    await expect(saved).toBeVisible();
    await page.reload();
    await expect(page.getByLabel('রোগনির্ণয়')).toHaveValue('কাল্পনিক রোগ');
    await expect(page.getByLabel('ওষুধের নাম')).toHaveValue('Zeba');
    await expect(page.getByLabel('কখন, কয়বার')).toHaveValue('১+০+১');

    const otherTab = await context.newPage();
    await otherTab.goto(page.url());
    await otherTab.getByLabel('পরামর্শ').fill('অন্য ট্যাবের লেখা');
    await expect(otherTab.getByText('সেভ হয়েছে', { exact: true })).toBeVisible();
    await otherTab.close();
    await page.getByLabel('পরামর্শ').fill('এই ট্যাবের লেখা');
    await expect(page.getByText('অন্য ট্যাবের লেখা')).toBeVisible();
    await page.getByRole('button', { name: 'এই পাতার লেখা রাখুন' }).click();
    await expect(saved).toBeVisible();

    await context.clearCookies();
    await page.getByLabel('ফলো-আপ').fill('৭ দিন পর');
    await expect(page.getByText('শেষ পরিবর্তন সেভ হয়নি')).toBeVisible();
    await page.getByLabel('ইমেইল').fill(email);
    await page.getByLabel('পাসওয়ার্ড', { exact: true }).fill(PASSWORD);
    await page.getByRole('button', { name: 'সাইন-ইন', exact: true }).click();
    await expect(page.getByLabel('ফলো-আপ')).toHaveValue('৭ দিন পর');
    await expect(saved).toBeVisible();
    await page.reload();
    await expect(page.getByLabel('ফলো-আপ')).toHaveValue('৭ দিন পর');
    await expect(page.getByLabel('পরামর্শ')).toHaveValue('এই ট্যাবের লেখা');

    await page.getByRole('button', { name: 'খসড়া বাতিল করুন' }).click();
    await page.getByRole('button', { name: 'হ্যাঁ, বাতিল করুন' }).click();
    await expect(page.getByText('এখনো কোনো খসড়া নেই।')).toBeVisible();
  });

  await test.step('a forgotten password is replaced, which ends the open session', async () => {
    const other = await context.browser()?.newContext({ locale: 'bn-BD', ignoreHTTPSErrors: true });
    if (!other) throw new Error('No browser');
    const elsewhere = await other.newPage();
    await elsewhere.goto(`${APP}/forgot-password`);
    await elsewhere.getByLabel('ইমেইল').fill(email);
    await elsewhere.getByRole('button', { name: 'লিংক পাঠান' }).click();
    await expect(elsewhere.getByRole('status')).toContainText(email);
    await elsewhere.goto(await linkFor(request, email, 'reset-password'));
    const password = 'another synthetic phrase';
    await elsewhere.getByLabel('পাসওয়ার্ড', { exact: true }).fill(password);
    await elsewhere.getByRole('button', { name: 'পাসওয়ার্ড বদলান' }).click();

    await elsewhere.getByLabel('ইমেইল').fill(email);
    await elsewhere.getByLabel('পাসওয়ার্ড', { exact: true }).fill(password);
    await elsewhere.getByRole('button', { name: 'সাইন-ইন', exact: true }).click();
    await expect(elsewhere.getByRole('heading', { name: 'স্বাগতম, ডা. সিনথেটিক' })).toBeVisible();
    await other.close();

    await page.reload();
    await expect(page.getByRole('heading', { name: 'সাইন-ইন করুন' })).toBeVisible();
  });

  expect(problems).toEqual([]);
});
