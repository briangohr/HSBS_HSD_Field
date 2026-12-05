// Browser test for the sealed demo page, /demo (SPEC_SteveDemo r4, rebuilt 12/5/2026 on the
// real app screens). Run: npm run e2e.
//
// /demo is one page: the Field rep's phone on the left (/demo/field), the RGM's phone on the
// right (/demo/rgm), and HealthFirst and the customer in the middle. The phones are the real
// RepReferral screens on sample data; their answers are built on the server and held in the
// page. Every flow URL points at a local counting server, so any read or send the demo made
// would show up.
//
// What must stay true:
// - Off (DEMO_ENABLED unset, or REP_APP_ENABLED not true): /demo, /demo/field and /demo/rgm
//   are plain 404s. On: any other /demo/<x> is a 404.
// - On: each page sets connect-src 'none', form-action 'none', frame-ancestors 'self',
//   SAMEORIGIN, no-store and noindex.
// - /join, /refer/<key> and /update/<key> answer exactly the same with the demo on and off.
// - Zero posts to any flow or the gateway, from the page loads through the whole walk.
// - After the first load nothing leaves the page, in either phone: the test fails on any
//   request and any request the policy blocked, through the whole click path: Track with
//   money and the quiet referral, its lead screen, the partner's Save (a second Save
//   changes nothing), the new step and $100 in both phones, My Earnings, My Team, Send with
//   the Planned booking box, the receipt, the customer's invite and pick, the booked call on
//   Track, and Reset.
// - No em dash or arrow on any screen. No sideways scroll at 390px or 1440px.

import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { chromium } from 'playwright';

const SITE_PORT = 4406;
const FLOW_PORT = 4416;
const BASE = `http://localhost:${SITE_PORT}`;
const KEY = 'b2'.repeat(20);
const SHOTS = process.env.DEMO_SHOTS || '';

// The counting stand-in for 1F, 1J, 7F and the gateway. It answers 404, which the app reads
// as an unknown key, the same on every run.
let flowHits = 0;
const flow = createServer((req, res) => {
  flowHits += 1;
  req.resume();
  res.writeHead(404, { 'content-type': 'application/json' });
  res.end('{"error":"unknown"}');
});
await new Promise((r) => flow.listen(FLOW_PORT, '127.0.0.1', r));
const FAKE = `http://127.0.0.1:${FLOW_PORT}/flow`;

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
    env: {
      ...process.env,
      REFERRAL_FLOW_URL: FAKE,
      FIELD_FLOW_URL: FAKE,
      PARTNER_FLOW_URL: FAKE,
      REGISTER_FLOW_URL: FAKE,
      GATEWAY_FLOW_URL: FAKE,
      DEMO_ENABLED: '',
      ...env,
    },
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

const DEMO_PAGES = ['/demo', '/demo/field', '/demo/rgm'];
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
await check('off: every demo page is a plain 404 with DEMO_ENABLED unset', async () => {
  for (const path of DEMO_PAGES) {
    const res = await fetch(`${BASE}${path}`);
    assert.equal(res.status, 404, path);
    assert.equal(await res.text(), 'Not found', path);
  }
  pagesOff = await snapshot();
});
killDev(dev);

dev = await startDev({ DEMO_ENABLED: 'true' });
await check('off: every demo page is a 404 with REP_APP_ENABLED unset', async () => {
  for (const path of DEMO_PAGES) assert.equal((await fetch(`${BASE}${path}`)).status, 404, path);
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

flowHits = 0;

await check('on: /demo/<anything else> is a 404', async () => {
  for (const path of ['/demo/other', '/demo/Field', '/demo/team']) assert.equal((await fetch(`${BASE}${path}`)).status, 404, path);
});

await check('on: headers seal every demo page', async () => {
  for (const path of DEMO_PAGES) {
    const res = await fetch(`${BASE}${path}`);
    assert.equal(res.status, 200, path);
    assert.equal(res.headers.get('content-security-policy'), "connect-src 'none'; form-action 'none'; frame-ancestors 'self'", path);
    assert.equal(res.headers.get('x-frame-options'), 'SAMEORIGIN', path);
    assert.equal(res.headers.get('cache-control'), 'no-store', path);
    assert.equal(res.headers.get('x-robots-tag'), 'noindex, nofollow', path);
    assert.equal(res.headers.get('referrer-policy'), 'no-referrer', path);
    const html = await res.text();
    assert.doesNotMatch(html, /fonts\.googleapis|vercel-insights|_vercel\/insights/, path);
  }
});

const context = await browser.newContext({ viewport: { width: 1440, height: 1700 }, deviceScaleFactor: 1 });
const page = await context.newPage();
// Runs in the page and in each phone.
await page.addInitScript(() => {
  window.__violations = [];
  document.addEventListener('securitypolicyviolation', (e) =>
    window.__violations.push({ what: `${e.violatedDirective} ${e.blockedURI}`, from: e.sourceFile || '' }),
  );
});
await page.goto(`${BASE}/demo`);
const field = page.frameLocator('#dm-frame-field');
const rgm = page.frameLocator('#dm-frame-rgm');
await field.locator('#rep-tabs [data-tab=track]').waitFor();
await rgm.locator('#rep-tabs [data-tab=team]').waitFor();
await page.waitForLoadState('networkidle');
for (const f of page.frames()) await f.addStyleTag({ content: 'astro-dev-toolbar { display: none !important; }' }).catch(() => {});
await page.waitForTimeout(1000);

// Astro dev's own module requests and its reload socket belong to the dev server, not the
// page; the deployed page has neither. Everything else counts.
const DEV_ONLY = /\/@vite\/|\/@id\/|\/@fs\/|\/node_modules\/|\/src\/|\/__astro|astro-dev-toolbar|\?astro|\.vite\//;
const late = [];
page.on('request', (r) => {
  if (!DEV_ONLY.test(r.url())) late.push(`request ${r.method()} ${r.url()}`);
});
const violationsNow = async () => {
  const out = [];
  for (const f of page.frames()) out.push(...(await f.evaluate(() => window.__violations ?? []).catch(() => [])));
  return out;
};
const startViolations = (await violationsNow()).length;
const shot = async (name) => {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true });
};
const flat = (s) => s.replace(/\s+/g, ' ').trim();
const text = async (loc) => flat(await loc.innerText());
const DASH_OR_ARROW = /[–—←-⇿⟵-⟿]/;
const noDashOrArrow = async () => {
  assert.doesNotMatch(await page.locator('body').innerText(), DASH_OR_ARROW, 'demo page');
  assert.doesNotMatch(await field.locator('body').innerText(), DASH_OR_ARROW, 'field phone');
  assert.doesNotMatch(await rgm.locator('body').innerText(), DASH_OR_ARROW, 'rgm phone');
};
const settle = () => page.waitForTimeout(500);

await check('layout: Field phone on the left, RGM phone on the right, house style head', async () => {
  const left = await page.locator('#dm-frame-field').boundingBox();
  const mid = await page.locator('#dm-partner').boundingBox();
  const right = await page.locator('#dm-frame-rgm').boundingBox();
  assert.ok(left.x < mid.x && mid.x < right.x, `${left.x} ${mid.x} ${right.x}`);
  // Counted in the document itself: Astro dev's toolbar keeps its own headings in a shadow root.
  assert.equal(await page.evaluate(() => document.querySelectorAll('h1').length), 1);
  assert.match(await text(page.locator('.dm-hero h1')), /^The rep and the RGM see every partner update and every dollar without asking\.$/);
  assert.equal(await page.locator('.dm-mast img[src="/logos/HSBS_horizontal_color.svg"]').count(), 1);
  assert.match(await text(page.locator('.dm-rev')), /^HSBS FIELD APP DEMO · REV \d{2}\/\d{4}$/);
  await shot('0-page');
});

await check('Track: the money tiles, and Cedar Point Smiles flagged No update in 8 days', async () => {
  await field.locator('#rep-tabs [data-tab=track]').click();
  await settle();
  const main = await text(field.locator('#rep-track-main'));
  assert.match(main, /4 Sent 3 In progress 1 Signed \$400 Total earned Paid \$100/);
  const row = await text(field.locator('.lead-row', { hasText: 'Cedar Point Smiles' }));
  assert.match(row, /Sent to HealthFirst No update in 8 days\./);
  await noDashOrArrow();
});

await check('lead: Where it stands opens with Sent to HealthFirst, and nothing else yet', async () => {
  await field.locator('.lead-row', { hasText: 'Cedar Point Smiles' }).click();
  await settle();
  const lead = await text(field.locator('#rep-lead'));
  assert.match(lead, /Where it stands [A-Z][a-z]{2} \d{1,2} Sent to HealthFirst \$100 when HealthFirst reaches them/);
  assert.doesNotMatch(lead, /Intro email/i);
  assert.match(lead, /No update in 8 days\./);
  await shot('1-lead');
});

await check('partner Save: pick first, then Reached shows in both phones, and a second Save changes nothing', async () => {
  await page.locator('#dm-save').click();
  assert.equal(await page.locator('#dm-save-note').innerText(), 'Pick where it stands first.');
  await page.getByRole('radio', { name: /Reached the customer/ }).check();
  await page.locator('#dm-save').click();
  assert.equal(await page.locator('#dm-save-note').innerText(), 'Saved. Jordan and Morgan see it now.');
  await settle();
  const lead = await text(field.locator('#rep-lead'));
  assert.match(lead, /Sent to HealthFirst [A-Z][a-z]{2} \d{1,2} HealthFirst talked with the doctor/);
  assert.match(lead, /\$100 earned/);
  assert.doesNotMatch(lead, /No update in/);
  await page.locator('#dm-save').click();
  assert.equal(await page.locator('#dm-save-note').innerText(), 'No change to save.');
  await field.locator('#rep-lead-back').click();
  await settle();
  assert.match(await text(field.locator('#rep-track-main')), /\$500 Total earned/);
  await shot('2-saved');
  await noDashOrArrow();
});

await check('My Earnings: $500 earned, $400 awaiting payment, $100 paid', async () => {
  await field.locator('#rep-tabs [data-tab=earnings]').click();
  await settle();
  assert.match(await text(field.locator('#rep-earnings')), /\$500 Total earned \$400 Awaiting payment \$100 Paid/);
});

await check("My Team: Jordan's save reached Morgan; Drew Coleman has no referral yet", async () => {
  await rgm.locator('#rep-tabs [data-tab=team]').click();
  await settle();
  assert.match(await text(rgm.locator('#team-tiles')), /7 Team referrals 3 Signed \$700 Team earned \$200 Team paid/);
  const panel = await text(rgm.locator('#team-panel'));
  assert.match(panel, /You've earned \$150/);
  assert.match(panel, /Drew Coleman[\s\S]*No referral yet/);
  await shot('3-team');
});

await check('Send: the Planned booking box follows the office OK and the best way to reach them', async () => {
  await field.locator('#rep-tabs [data-tab=send]').click();
  await field.locator('#rep-pick [data-company=HealthFirst]').click();
  const box = field.locator('[data-dm-plan=HealthFirst]');
  assert.match(await text(box), /PLANNED Book the intro call With the office's OK, HealthFirst offers three times for a short intro call\./i);
  await field.locator('#rep-form input[name=permission]').check();
  await field.locator('#rep-form input[name=preferredContact][value=Call]').check();
  assert.match(await text(box), /HealthFirst will call the office\. No invite goes out\./);
  await field.locator('#rep-form input[name=preferredContact][value=Text]').check();
  assert.match(await text(box), /HealthFirst texts Riley three times to pick from: [A-Z][a-z]{2} [A-Z][a-z]{2} \d{1,2}, 10 AM [A-Z][a-z]{2} [A-Z][a-z]{2} \d{1,2}, 2 PM [A-Z][a-z]{2} [A-Z][a-z]{2} \d{1,2}, 9 AM$/);
  await shot('4-send');
});

await check('Send, receipt and the invite: the customer gets the shared invite text and picks a time', async () => {
  await field.locator('#rep-send-button').click();
  await field.locator('#rep-receipt:not([hidden])').waitFor();
  await settle();
  assert.match(await text(field.locator('#rep-receipt')), /Planned\. HealthFirst texts Riley three times to pick from\./);
  const msg = await page.locator('#dm-invite-msg').innerText();
  assert.match(msg, /^Hi Riley, this is HealthFirst\. Jordan Ellis from Henry Schein/);
  assert.match(msg, /Reply STOP to opt out\.$/);
  assert.ok(msg.length < 320, `${msg.length}`);
  await page.locator('#dm-picks button').first().click();
  assert.match(await page.locator('#dm-pick-note').innerText(), /10 AM/);
  await shot('5-invite');
});

await check('Track: the new referral shows the booked call, and Morgan sees the eighth referral', async () => {
  await field.locator('#rep-track-this').click();
  await settle();
  const row = await text(field.locator('.lead-row', { hasText: 'Birchwood Family Dental' }));
  assert.match(row, /Planned\. Intro call booked: [A-Z][a-z]{2} [A-Z][a-z]{2} \d{1,2}, 10 AM/);
  await field.locator('.lead-row', { hasText: 'Birchwood Family Dental' }).click();
  await settle();
  assert.match(await text(field.locator('#rep-lead')), /Invite texted to Riley Chen[\s\S]*Riley picked .+, 10 AM\. Intro call booked/);
  await rgm.locator('#team-refresh').click();
  await settle();
  assert.match(await text(rgm.locator('#team-tiles')), /^8 Team referrals/);
  await shot('6-booked');
  await noDashOrArrow();
});

await check('Reset returns both phones and the middle column to the start', async () => {
  await page.locator('#dm-reset').click();
  await page.waitForTimeout(800);
  await field.locator('#rep-tabs [data-tab=track]').click();
  await settle();
  assert.match(await text(field.locator('#rep-track-main')), /4 Sent 3 In progress 1 Signed \$400 Total earned/);
  assert.equal(await field.locator('.lead-row', { hasText: 'Birchwood Family Dental' }).count(), 0);
  assert.equal(await page.locator('#dm-save-note').innerText(), '');
  assert.equal(await page.locator('input[name=dm-stand]:checked').count(), 0);
  assert.equal(await page.locator('#dm-invite-msg').isVisible(), false);
  await rgm.locator('#rep-tabs [data-tab=team]').click();
  await settle();
  assert.match(await text(rgm.locator('#team-tiles')), /^7 Team referrals 3 Signed \$600/);
});

await check('no sideways scroll on the page or in either phone at 1440px', async () => {
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth), false);
  for (const f of page.frames()) {
    if (f === page.mainFrame()) continue;
    assert.equal(await f.evaluate(() => document.documentElement.scrollWidth > window.innerWidth), false, f.url());
  }
});

await check('nothing left the page after the first load, blocked requests included', async () => {
  // A block raised by Astro dev's own scripts (its reload socket, its toolbar's image audit)
  // is the dev server's, not the page's; the deployed page has neither.
  const violations = (await violationsNow()).slice(startViolations).filter((v) => !DEV_ONLY.test(v.from));
  assert.deepEqual([...late, ...violations.map((v) => `blocked ${v.what} from ${v.from}`)], []);
});

await check('no flow or gateway post from any demo page load or click', async () => {
  assert.equal(flowHits, 0);
});

await context.close();

const narrow = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
const small = await narrow.newPage();
await check('no sideways scroll at 390px, and the phones stack Field first', async () => {
  await small.goto(`${BASE}/demo`);
  await small.frameLocator('#dm-frame-field').locator('#rep-tabs').waitFor({ state: 'attached' });
  await small.waitForLoadState('networkidle');
  assert.equal(await small.evaluate(() => document.documentElement.scrollWidth > window.innerWidth), false);
  const a = await small.locator('#dm-frame-field').boundingBox();
  const b = await small.locator('#dm-frame-rgm').boundingBox();
  assert.ok(a.y < b.y, `${a.y} ${b.y}`);
  assert.equal(flowHits, 0);
});
await narrow.close();

await browser.close();
killDev(dev);
flow.close();

for (const [state, label] of results) console.log(`${state}  ${label}`);
const failed = results.filter(([s]) => s === 'FAIL').length;
console.log(`\n${results.length - failed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
