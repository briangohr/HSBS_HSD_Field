import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { TALKED_CHOICES, TALKED_FOR } from './partner-form.mjs';
import { RETIRED_CHOICE_CODES, STAND_CHOICES, STAND_WORDS } from './partner-status-words.mjs';

// The Power BI board turns each stored Service Cases word into a stage through the Status
// Rung Map list. A word the map does not know shows as an "Unmapped word" exception, so the
// case drops out of the stage counts (12/1/2026: 45 cases did, on two Talked To Doctor words).
// These are the map's words for the two columns 7F writes, copied from the map at 74 rows
// (Mapping Rev "LTI-SHARED-011 r4 addendum 12/1/2026"). A new stored word fails here: ask
// for a map row first, then add the word to this copy in the same PR.
const MAP_WORDS = {
  'Partner Status': [
    'Introduced', 'Introduced to Solution Company', 'Trying to reach', 'Attempting contact',
    'No change this week', 'Reached', 'Connected', 'Meeting set', 'Scheduled',
    'Proposal or agreement sent', 'Proposal sent', 'Signed', 'Close won', 'Won', 'Closed - Won',
    'Complete', 'Not moving forward', 'Close loss', 'Closed - Lost', 'Lost', 'Not a Fit',
    'Hand back to HSBS', 'Returned to HSBS', 'Handed back', 'Closed',
  ],
  'Talked To Doctor': ['Not yet', 'Not yet, still trying', "Not yet, haven't tried", 'Yes'],
};

const known = (column, word) => MAP_WORDS[column].some((w) => w.toLowerCase() === word.trim().toLowerCase());

/** Partner Status words in the contract's "What 7F stores per choice" table, by choice code. */
function contractStores() {
  const doc = readFileSync(new URL('../../docs/field-flow-contract.md', import.meta.url), 'utf8');
  const start = doc.indexOf('What 7F stores per choice');
  assert.ok(start > 0, 'contract table "What 7F stores per choice" not found');
  const lines = doc.slice(start).split('\n');
  const first = lines.findIndex((l) => l.startsWith('|'));
  const end = lines.findIndex((l, i) => i > first && !l.startsWith('|'));
  const rows = lines.slice(first, end).filter((l) => l.startsWith('| `'));
  const out = new Map();
  for (const row of rows) {
    const [choices, status] = row.split('|').slice(1, 3).map((c) => c.trim());
    const codes = [...choices.matchAll(/`([a-z_]+)`/g)].map((m) => m[1]);
    const words = status.split(',').map((w) => w.trim());
    // "meeting, proposal, signed" pair up with "Meeting set, Proposal or agreement sent, Signed".
    codes.forEach((code, i) => out.set(code, words.length === codes.length ? words[i] : words[0]));
  }
  return out;
}

test('every Talked To Doctor word 7F stores has a board map row', () => {
  const words = new Set([...TALKED_CHOICES, ...Object.values(TALKED_FOR).filter(Boolean)]);
  for (const word of words) assert.ok(known('Talked To Doctor', word), `no map row: Talked To Doctor "${word}"`);
});

test('every Partner Status word 7F stores has a board map row', () => {
  const stores = contractStores();
  const codes = [...STAND_CHOICES.map((c) => c.code), ...RETIRED_CHOICE_CODES];
  for (const code of codes) assert.ok(stores.has(code), `contract table has no row for choice ${code}`);
  for (const [code, word] of stores) {
    if (word.startsWith('unchanged')) continue;
    assert.ok(known('Partner Status', word), `no map row: Partner Status "${word}" (choice ${code})`);
  }
  for (const word of STAND_WORDS) assert.ok(known('Partner Status', word), `no map row: Partner Status "${word}"`);
});

test('the guard fails on a word the map does not know', () => {
  assert.equal(known('Talked To Doctor', 'Left a voicemail'), false);
  assert.equal(known('Partner Status', 'Reached'), true);
});
