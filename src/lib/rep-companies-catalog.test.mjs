// LTI-SHARED-016 M2: the shared partner catalog (@hsbs/shared/partners) is the one list both
// apps will read. Until this app's own table retires (after both apps pin it, rule 8), each
// REP_COMPANIES row must match a catalog entry exactly, so the two cannot drift.
import assert from 'node:assert/strict';
import test from 'node:test';
import { partner } from '@hsbs/shared/partners';
import { REP_COMPANIES } from './rep-companies.mjs';

test('every REP_COMPANIES key, name and Solutions value matches the shared catalog', () => {
  for (const c of REP_COMPANIES) {
    const p = partner(c.key);
    assert.ok(p, `${c.key} is in the catalog`);
    assert.equal(p.name, c.name, c.key);
    assert.equal(p.solutions, c.solutions, c.key);
  }
});
