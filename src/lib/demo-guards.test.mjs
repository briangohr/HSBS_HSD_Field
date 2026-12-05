// Guards for the sealed /demo page (SPEC_SteveDemo r4). The demo may show the app; it may
// never reach a flow, the gateway or the network, and its copy follows the customer rules.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const DEMO_FILES = ['src/pages/demo.astro', 'src/lib/demo.mjs'];
const read = (path) => readFileSync(path, 'utf8');
const importsOf = (src) => [...src.matchAll(/^\s*import\s+(?:[^'"]*?\sfrom\s+)?['"]([^'"]+)['"]/gm)].map((m) => m[1]);

// Every module a demo file may import. Each is pure or server-only and posts nothing.
const ALLOWED = new Set([
  '../styles/global.css',
  '../lib/http',
  '../lib/demo.mjs',
  '../lib/partner-status-words.mjs',
  '@hsbs/shared/partners',
  '@hsbs/shared/intro-booking',
]);

test('demo files import only the allowed modules, and never 1F, 1J, 7F or the gateway', () => {
  for (const file of DEMO_FILES) {
    for (const spec of importsOf(read(file))) {
      assert.ok(ALLOWED.has(spec), `${file} imports ${spec}`);
      assert.doesNotMatch(spec, /field-flow|register-flow|partner-flow|gateway|rep-submit|register-submit|confirm-submit|intro-run|intro-job/, `${file} imports ${spec}`);
    }
  }
});

test('the modules the demo pulls in import nothing that posts', () => {
  assert.deepEqual(importsOf(read('src/lib/partner-status-words.mjs')), []);
  assert.deepEqual(importsOf(read('src/lib/http.ts')), ['node:crypto']);
});

test('demo files hold no network call, form or dynamic import', () => {
  for (const file of DEMO_FILES) {
    const src = read(file);
    for (const banned of [/\bfetch\s*\(/, /XMLHttpRequest/, /sendBeacon/, /WebSocket/, /EventSource/, /<form\b/i, /\bimport\s*\(/, /https?:\/\//]) {
      assert.doesNotMatch(src, banned, `${file}: ${banned}`);
    }
  }
});

test('the page sets connect-src none and form-action none, and is off unless the switch says on', () => {
  const page = read('src/pages/demo.astro');
  assert.match(page, /headers\.set\('Content-Security-Policy', "connect-src 'none'; form-action 'none'"\)/);
  assert.match(page, /if \(!demoEnabled\(process\.env\)\) \{\s*return secretUrlNotFound\(\);/);
});

test('copy: approved spellings, no em dashes or arrows, no HSPA, HSRA or NumbersIQ, no sell sheet', () => {
  for (const file of DEMO_FILES) {
    const src = read(file);
    assert.doesNotMatch(src, /[–—←-⇿⟵-⟿]/, `${file}: dash or arrow`);
    assert.doesNotMatch(src, /HSPA|HSRA|NumbersIQ/, file);
    assert.doesNotMatch(src, /sell sheet|one-pager|one pager/i, file);
    assert.doesNotMatch(src, /Health First|Healthfirst|Direct dental|Go Tu|GOTU/, file);
  }
});
