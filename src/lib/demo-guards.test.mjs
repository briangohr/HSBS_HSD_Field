// Guards for the sealed /demo page (SPEC_SteveDemo r4, rebuilt 12/5/2026 on the real app
// screens). The demo shows the real app with sample data; it may never reach a flow, the
// gateway or the network, and its copy follows the customer rules.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const PARENT = 'src/pages/demo/index.astro';
const PHONE = 'src/pages/demo/[view].astro';
const read = (path) => readFileSync(path, 'utf8');
const importsOf = (src) => [...src.matchAll(/^\s*import\s+(?:[^'"]*?\sfrom\s+)?['"]([^'"]+)['"]/gm)].map((m) => m[1]);
// Code without its comments, so a JSDoc type such as import('./x.mjs').T is not read as a
// dynamic import and a comment that names fetch is not read as a call.
const code = (src) => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/.*$/gm, '$1');

// Every module each demo file may import. Each is pure, or server only and never called to
// post: the phones get their answers from demo-snapshots.mjs, built with the live routes'
// own shaping code from sample data.
const ALLOWED = {
  [PARENT]: ['../../lib/http', '../../lib/demo.mjs', '../../lib/partner-status-words.mjs', '../../lib/track.mjs'],
  [PHONE]: [
    '../../styles/global.css',
    '../../components/RepReferral.astro',
    '../../lib/http',
    '../../lib/demo.mjs',
    '../../lib/demo-data.mjs',
    '../../lib/demo-snapshots.mjs',
    '../../lib/track.mjs',
  ],
  'src/lib/demo.mjs': ['@hsbs/shared/intro-booking', '@hsbs/shared/partners'],
  'src/lib/demo-data.mjs': [],
  'src/lib/demo-snapshots.mjs': ['./track.mjs', './rep-lead.mjs', './rep-track.mjs', './rep-reads.mjs', './rep-team.mjs', './rep-pay-plan.mjs', './demo-data.mjs'],
};
const DEMO_FILES = Object.keys(ALLOWED);

test('demo files import only the allowed modules, and never 1F, 1J, 7F or the gateway directly', () => {
  for (const file of DEMO_FILES) {
    for (const spec of importsOf(read(file))) {
      assert.ok(ALLOWED[file].includes(spec), `${file} imports ${spec}`);
      assert.doesNotMatch(spec, /field-flow|register-flow|partner-flow|gateway|rep-submit|register-submit|confirm-submit|intro-run|intro-job|Analytics/, `${file} imports ${spec}`);
    }
  }
});

test('demo files call no flow read or send, and use only the pure parts of the read modules', () => {
  for (const file of DEMO_FILES) {
    const src = code(read(file));
    assert.doesNotMatch(src, /\b(lookupReferral|listReferrals|listEarnings|listTeam|submitReferral|readReferrals|readEarnings|readTeam|submitRep|callGateway|postFlow)\b/, file);
  }
  const snap = code(read('src/lib/demo-snapshots.mjs'));
  assert.match(snap, /import \{ moneyView \} from '\.\/rep-reads\.mjs'/);
  assert.match(snap, /import \{ shapeTeam \} from '\.\/rep-team\.mjs'/);
  // moneyView shapes rows it is given; it reads nothing.
  const reads = read('src/lib/rep-reads.mjs');
  const body = reads.slice(reads.indexOf('export function moneyView'), reads.indexOf('\n}\n', reads.indexOf('export function moneyView')));
  assert.doesNotMatch(body, /await|list(Referrals|Earnings)|lookupReferral/);
});

test('demo files hold no network call, form, dynamic import or outside address', () => {
  for (const file of DEMO_FILES) {
    const src = code(read(file));
    for (const banned of [/\bfetch\s*\(/, /XMLHttpRequest/, /sendBeacon/, /WebSocket/, /EventSource/, /<form\b/i, /\bimport\s*\(/, /https?:\/\//, /fonts\.googleapis/]) {
      assert.doesNotMatch(src, banned, `${file}: ${banned}`);
    }
  }
});

test("the phone's stand-in replaces fetch and never keeps the browser's own", () => {
  const src = code(read(PHONE));
  assert.deepEqual(src.match(/\bfetch\b/g), ['fetch']);
  assert.match(src, /window\.fetch = async \(input, init\) => \{/);
  assert.doesNotMatch(src, /\.bind\(window\)|Reflect\.|globalThis\.fetch/);
  // Unknown paths get a 404 from the stand-in, not the network.
  assert.match(src, /return reply\(\{ error: 'This screen is not in the demo\.' \}, 404\);/);
});

test('both pages are off unless the switch says on, and seal the page with the same headers', () => {
  for (const file of [PARENT, PHONE]) {
    const page = read(file);
    assert.match(page, /if \(!demoEnabled\(process\.env\)\) \{\s*return secretUrlNotFound\(\);/, file);
    assert.match(page, /headers\.set\('Content-Security-Policy', "connect-src 'none'; form-action 'none'; frame-ancestors 'self'"\)/, file);
    assert.match(page, /headers\.set\('X-Frame-Options', 'SAMEORIGIN'\)/, file);
    assert.match(page, /headers\.set\('Cache-Control', 'no-store'\)/, file);
    assert.match(page, /headers\.set\('X-Robots-Tag', 'noindex, nofollow'\)/, file);
    assert.match(page, /headers\.set\('Referrer-Policy', 'no-referrer'\)/, file);
  }
  assert.match(read(PHONE), /const view = Astro\.params\.view === 'field' \|\| Astro\.params\.view === 'rgm' \? Astro\.params\.view : '';\s*if \(!view\) \{\s*return secretUrlNotFound\(\);/);
});

test('the /demo page frames only its own two phones, Field on the left and RGM on the right', () => {
  const srcs = [...read(PARENT).matchAll(/<iframe\s+src="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(srcs, ['/demo/field', '/demo/rgm']);
});

test('copy: approved spellings, no em dashes or arrows, no HSPA, HSRA or NumbersIQ, no sell sheet', () => {
  for (const file of DEMO_FILES) {
    const src = read(file);
    assert.doesNotMatch(src, /[–—←-⇿⟵-⟿]/, `${file}: dash or arrow`);
    assert.doesNotMatch(src, /HSPA|HSRA|NumbersIQ/, file);
    assert.doesNotMatch(src, /sell sheet|one-pager|one pager/i, file);
    assert.doesNotMatch(src, /Health First|Healthfirst|Direct dental|Go Tu|GOTU/, file);
    assert.doesNotMatch(src, /\bRM\b/, `${file}: RGM, never RM`);
  }
});
