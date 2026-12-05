// Browser test for the sealed demo page, /demo (SPEC_SteveDemo r4). Run: npm run e2e.
// Starts the Astro dev server with no flow URL set; the page holds its own example data.
//
// What must stay true:
// - Off (DEMO_ENABLED unset, or REP_APP_ENABLED not true): /demo is a plain 404.
// - On: the response sets connect-src 'none' and form-action 'none', no-store and noindex.
// - /join, /refer/<key> and /update/<key> answer exactly the same with the demo on and off.
// - After the first load nothing leaves the page: the test fails on any request, and on any
//   request the page's policy blocked, through the whole click path: Track with one quiet
//   HealthFirst referral, its history, the partner's view, Save "Reached the customer" (a
//   second Save adds no line), back to Track (new status and a dated line), My Team (one
//   quiet referral, one "No referral yet"), the planned booking (Text, Email, Call and no
//   consent) to "Intro call booked", and Reset.
// - Every planned screen says Planned. No em dash or arrow on any screen. No sideways
//   scroll at 375px.

import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { chromium, devices } from 'playwright';

const SITE_PORT = 4406;
const BASE = `http://localhost:${SITE_PORT}`;
const KEY = 'b2'.repeat(20);
const SHOTS = process.env.DEMO_SHOTS || '';

function stopDev() {
  try {
    execFileSync('npx', ['astro', 'dev', 'stop'], { stdio: 'ignore' });
  } catch {
    // not running
  }
}

async function startDev(env) {
  stopDev();
  const child = spawn('npx', ['astro', 'dev', '--port', String(SITE_PORT)], {
    env: { ...process.env, REFERRAL_FLOW_URL: '', FIELD_FLOW_URL: '', PARTNER_FLOW_URL: '', REGISTER_FLOW_URL: '', DEMO_ENABLED: '', ...env },
    stdio: 'ignore',
    detached: true,
  });
  for (let i = 0; i < 90; i += 1) {
    try {
      const res = await fetch(`${BASE}/favicon.svg`);
      if (res.status === 200) return child;
    } catch {
      // not up yet
    }
    await new Promise((r) => setTimeout(r, 1000));
  }
  throw new Error('dev server did not start');
}

function killDev(child) {
  try {
    process.kill(-child.pid, 'SIGTERM');
  } catch {
    // already gone
  }
  stopDev();
}

const results = [];
const check = (label, fn) =>
  fn().then(
    () => results.push(['PASS', label]),
    (err) => results.push(['FAIL', `${label}: ${err.message}`]),
  );

const OTHER_PAGES = ['/join', `/refer/${KEY}`, `/update/${KEY}`];
const snapshot = async () => {
  const out = {};
  for (const path of OTHER_PAGES) {
    const res = await fetch(`${BASE}${path}`, { redirect: 'manual' });
    out[path] = { status: res.status, body: await res.text() };
  }
  return out;
};

const launchOptions = process.env.PW_CHROMIUM_PATH ? { executablePath: process.env.PW_CHROMIUM_PATH } : {};
const browser = await chromium.launch(launchOptions);

// 1. Off: 404 with DEMO_ENABLED unset, and with REP_APP_ENABLED off.
let dev = await startDev({ REP_APP_ENABLED: 'true' });
let pagesOff = {};
await check('off: /demo is a plain 404 with DEMO_ENABLED unset', async () => {
  const res = await fetch(`${BASE}/demo`);
  assert.equal(res.status, 404);
  assert.equal(await res.text(), 'Not found');
  pagesOff = await snapshot();
});
killDev(dev);

dev = await startDev({ DEMO_ENABLED: 'true' });
await check('off: /demo is a plain 404 with REP_APP_ENABLED unset', async () => {
  const res = await fetch(`${BASE}/demo`);
  assert.equal(res.status, 404);
});
killDev(dev);

// 2. On.
dev = await startDev({ REP_APP_ENABLED: 'true', DEMO_ENABLED: 'true' });

await check('on: other pages answer exactly as with the demo off', async () => {
  const pagesOn = await snapshot();
  for (const path of OTHER_PAGES) {
    assert.equal(pagesOn[path].status, pagesOff[path].status, path);
    assert.equal(pagesOn[path].body, pagesOff[path].body, path);
  }
});

await check('on: headers seal the page', async () => {
  const res = await fetch(`${BASE}/demo`);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('content-security-policy'), "connect-src 'none'; form-action 'none'");
  assert.equal(res.headers.get('cache-control'), 'no-store');
  assert.equal(res.headers.get('x-robots-tag'), 'noindex, nofollow');
  const html = await res.text();
  assert.doesNotMatch(html, /<form\b/i);
  assert.doesNotMatch(html, /fonts\.googleapis|vercel-insights|_vercel\/insights/);
});

const context = await browser.newContext({ ...devices['iPhone 13'], viewport: { width: 375, height: 812 } });
const page = await context.newPage();
await page.addInitScript(() => {
  window.__violations = [];
  document.addEventListener('securitypolicyviolation', (e) => window.__violations.push(`${e.violatedDirective} ${e.blockedURI}`));
});
await page.goto(`${BASE}/demo`);
await page.waitForSelector('body[data-ready="true"]');
await page.addStyleTag({ content: 'astro-dev-toolbar { display: none !important; }' });
await page.waitForLoadState('networkidle');
await page.waitForTimeout(1500);

// Astro dev's own module requests and its reload socket belong to the dev server, not the
// page; the deployed page has neither. Everything else counts.
const DEV_ONLY = /\/@vite\/|\/@id\/|\/@fs\/|\/node_modules\/|\/src\/|\/__astro|astro-dev-toolbar|\?astro|\.vite\//;
const late = [];
page.on('request', (r) => {
  if (!DEV_ONLY.test(r.url())) late.push(`request ${r.method()} ${r.url()}`);
});
const startViolations = await page.evaluate(() => window.__violations.length);
const shot = async (name) => {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true });
};
const screenText = () => page.locator('#dm-screen').innerText();
const noDashOrArrow = async () => assert.doesNotMatch(await page.locator('body').innerText(), /[–—←-⇿]/);

await check('Track: one quiet HealthFirst referral, flagged No update in 8 days', async () => {
  await shot('1-track');
  const flags = page.locator('#dm-track-list .dm-flag');
  assert.equal(await flags.count(), 1);
  assert.equal(await flags.first().innerText(), 'No update in 8 days');
  const row = page.locator('#dm-track-list .dm-row', { has: page.locator('.dm-flag') });
  assert.match(await row.innerText(), /Cedar Point Smiles[\s\S]*HealthFirst/);
  assert.match(await page.locator('#dm-tag').innerText(), /DEMO\. Example data only/);
  await noDashOrArrow();
});

await check('history, partner view, Save, and a second Save adds no line', async () => {
  await page.locator('#dm-track-list .dm-row', { hasText: 'Cedar Point Smiles' }).click();
  const before = await page.locator('#dm-history li').count();
  assert.match(await page.locator('#dm-history').innerText(), /Sent to HealthFirst/);
  await shot('2-history');
  await page.getByRole('button', { name: "Show HealthFirst's update page" }).click();
  assert.match(await screenText(), /What the partner sees/);
  await page.getByRole('button', { name: 'Save' }).click();
  assert.equal(await page.locator('#dm-save-note').innerText(), 'Pick where it stands first.');
  await page.getByRole('radio', { name: /Reached the customer/ }).check();
  await page.getByRole('button', { name: 'Save' }).click();
  assert.equal(await page.locator('#dm-save-note').innerText(), 'Saved. The rep sees it now.');
  await shot('3-partner-saved');
  await page.getByRole('radio', { name: /Reached the customer/ }).check();
  await page.getByRole('button', { name: 'Save' }).click();
  assert.equal(await page.locator('#dm-save-note').innerText(), 'No change to save.');
  await page.getByRole('button', { name: "Back to the rep's app" }).click();
  const row = page.locator('#dm-track-list .dm-row', { hasText: 'Cedar Point Smiles' });
  assert.match(await row.innerText(), /Reached the customer/);
  assert.equal(await page.locator('#dm-track-list .dm-flag').count(), 0);
  await shot('4-track-updated');
  await row.click();
  assert.equal(await page.locator('#dm-history li').count(), before + 1);
  assert.match(await page.locator('#dm-history li').first().innerText(), /HealthFirst: Reached the customer/);
  await noDashOrArrow();
});

await check('My Team: totals, one quiet referral, one No referral yet', async () => {
  await page.getByRole('button', { name: 'My Team' }).click();
  const list = await page.locator('#dm-team-list').innerText();
  assert.match(list, /Taylor Brooks, AE[\s\S]*Summit Pediatric Dental\. No update in 9 days/);
  assert.match(list, /Drew Coleman, FSC[\s\S]*No referral yet/);
  assert.match(await screenText(), /\d+\s+Team referrals/);
  await shot('5-team');
  await noDashOrArrow();
});

await check('planned booking: Text invite, the customer picks a time, Track shows Intro call booked', async () => {
  await page.getByRole('button', { name: 'Send' }).click();
  assert.match(await screenText(), /PLANNED/);
  assert.match(await screenText(), /We offer three times/);
  await shot('6-send');
  await page.getByRole('button', { name: 'Preview the invite' }).click();
  assert.match(await screenText(), /PLANNED/);
  const text = await page.locator('#dm-invite').innerText();
  assert.match(text, /^Hi Riley, this is HealthFirst\. Jordan Ellis from Henry Schein/);
  assert.match(text, /Reply STOP to opt out\.$/);
  assert.ok(text.length < 320, `${text.length}`);
  await shot('7-invite-text');
  await page.locator('.dm-pick').first().click();
  const row = page.locator('#dm-track-list .dm-row', { hasText: 'Birchwood Family Dental' });
  assert.match(await row.innerText(), /Intro call booked/);
  assert.match(await row.innerText(), /PLANNED/);
  assert.equal(await page.locator('#dm-track-list .dm-planned').count(), 1);
  await shot('8-booked');
  await row.click();
  assert.match(await screenText(), /PLANNED/);
  assert.match(await page.locator('#dm-history').innerText(), /Riley picked [A-Z][a-z]{2} [A-Z][a-z]{2} \d+, 10 AM[\s\S]*Invite texted to Riley Chen/);
  await noDashOrArrow();
});

await check('planned booking: Email invite has a subject; Call sends no invite; no consent, no invite', async () => {
  await page.getByRole('button', { name: 'Send' }).click();
  await page.getByRole('radio', { name: 'Email', exact: true }).check();
  await page.getByRole('button', { name: 'Preview the invite' }).click();
  assert.equal(await page.locator('.dm-subject').innerText(), 'Pick a time to talk with HealthFirst');
  assert.match(await page.locator('#dm-invite').innerText(), /If you would rather not hear from us, reply and say so\./);
  await shot('9-invite-email');
  await page.getByRole('button', { name: 'Back to Send' }).click();
  await page.getByRole('radio', { name: 'Call', exact: true }).check();
  assert.match(await screenText(), /HealthFirst will call the office\. No invite goes out\./);
  await page.getByRole('radio', { name: 'Text', exact: true }).check();
  await page.getByLabel(/The office agreed to a call from HealthFirst/).uncheck();
  await page.getByRole('button', { name: 'Preview the invite' }).click();
  assert.match(await page.locator('#dm-send-note').innerText(), /No invite without the office agreeing to a call/);
  assert.equal(await page.locator('#dm-invite').count(), 0);
  await page.getByLabel(/The office agreed to a call from HealthFirst/).check();
  await page.getByRole('radio', { name: 'Call', exact: true }).check();
  await page.getByRole('button', { name: 'Send to HealthFirst' }).click();
  const row = page.locator('#dm-track-list .dm-row', { hasText: 'Birchwood Family Dental' });
  assert.doesNotMatch(await row.innerText(), /Intro call booked/);
  assert.match(await row.innerText(), /PLANNED/);
});

await check('Reset returns to the start', async () => {
  await page.getByRole('button', { name: 'Reset' }).click();
  assert.equal(await page.locator('#dm-track-list .dm-flag').count(), 1);
  assert.equal(await page.locator('#dm-track-list .dm-row', { hasText: 'Birchwood Family Dental' }).count(), 0);
  assert.equal(await page.locator('#dm-track-list .dm-planned').count(), 0);
});

await check('no sideways scroll at 375px', async () => {
  const wide = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  assert.equal(wide, false);
});

await check('nothing left the page after the first load, blocked requests included', async () => {
  const violations = await page.evaluate((n) => window.__violations.slice(n), startViolations);
  assert.deepEqual([...late, ...violations.map((v) => `blocked ${v}`)], []);
});

await browser.close();
killDev(dev);

for (const [state, label] of results) console.log(`${state}  ${label}`);
const failed = results.filter(([s]) => s === 'FAIL').length;
console.log(`\n${results.length - failed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
