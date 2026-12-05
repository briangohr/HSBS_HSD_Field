// The shared package (@hsbs/shared) is pinned as a vendored tarball, not pulled from a
// registry. This test is the one place its hash is recorded (LTI-SHARED-014 P0-2). A new
// version means a new tarball in vendor/, a new version and hash here, and a new
// package.json entry, in one pull request.
//
// The first import runs every test in the package (its 6 oneLine asserts and later
// modules' tests) inside this app's `npm test`.
import '@hsbs/shared/tests';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const VERSION = '0.1.0';
const TARBALL = `vendor/hsbs-shared-${VERSION}.tgz`;
const SHA256 = '67561037943ef304a908decc9f0d290f34173b14790540aaf4e20b2ca113d32a';

const readJson = (path) => JSON.parse(readFileSync(path, 'utf8'));

test('package.json pins @hsbs/shared to the vendored tarball', () => {
  assert.equal(readJson('package.json').dependencies['@hsbs/shared'], `file:${TARBALL}`);
});

test('the vendored tarball has the recorded SHA-256', () => {
  assert.equal(createHash('sha256').update(readFileSync(TARBALL)).digest('hex'), SHA256);
});

test('the installed @hsbs/shared is the pinned version', () => {
  assert.equal(readJson('node_modules/@hsbs/shared/package.json').version, VERSION);
});
