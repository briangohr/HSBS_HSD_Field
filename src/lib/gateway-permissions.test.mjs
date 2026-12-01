// Every column the intro job writes must be one the generated gateway allows for that list and op
// (Codex review of PR 76, P2 #3). Run the job on the in-memory store, record each create and patch,
// and check the keys against the Allowlist the builder puts in the flow. Writes nothing.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { test } from 'node:test';
import { createFakeStore } from './gateway-fake.mjs';
import { runIntro } from './intro-run.mjs';

const BUILDER = 'docs/build/gateway/build_gateway_package.py';

/** The Allowlist the built flow holds, after `edit` (Python, with the lists as `rules`). */
function builtRules(edit = '') {
  const script = [
    'import importlib.util, json',
    `spec = importlib.util.spec_from_file_location('builder', ${JSON.stringify(BUILDER)})`,
    'm = importlib.util.module_from_spec(spec)',
    'spec.loader.exec_module(m)',
    "rules = m.definition('x' * 16)['actions']['Allowlist']['inputs']",
    edit,
    'print(json.dumps(rules))',
  ].join('\n');
  return JSON.parse(execFileSync('python3', ['-I', '-B', '-c', script], { encoding: 'utf8' }));
}

/** Writes the generated flow would refuse: one 'op list column' line each. */
function refused(writes, rules) {
  const out = new Set();
  for (const { op, list, keys } of writes) {
    for (const key of keys) if (!rules[list]?.[op]?.includes(key)) out.add(`${op} ${list} ${key}`);
  }
  return [...out].sort();
}

const STAFF = 'HS Staffing / Recruiting Services (including GoTu)';
const lists = (referral) => ({
  'Field Settings': [
    { Title: 'MailOwner', Value: 'owner@example.invalid' },
    { Title: 'IntroCc', Value: 'cc@example.invalid' },
    { Title: 'IntroReplyTo', Value: 'reply@example.invalid' },
    { Title: 'IntroSignatureEmail', Value: 'sign@example.invalid' },
  ],
  Routing: [
    { Title: 'HealthFirst', Primaryemail: 'hf@example.invalid', Primaryname: 'HF', Verified: true, Greeting: 'Hello', ShowState: true },
    { Title: STAFF, Primaryemail: 'staff@example.invalid', Primaryname: 'Pat', Verified: true },
  ],
  Referrals: [
    {
      Title: 'HSBS-F90',
      Source: 'Rep app',
      Route: 'Direct to partner',
      Created: '2026-12-02T14:50:00Z',
      PracticeName: 'TEST North Side Dental',
      Referring_x0020_Rep: 'Test Rep',
      Referring_x0020_Rep_x0020_Email: 'rep@example.invalid',
      Test: true,
      ...referral,
    },
  ],
  'Service Cases': [],
  'Field Send Log': [],
  'Rep Roster': [{ RepEmail: 'rep@example.invalid', Role: 'RM' }],
});

/** Run the job over a few worlds that reach every write it makes: cases, mail log, stamps, lock,
 * TEST cursor, alerts. Returns each create and patch with its field keys. */
async function introWrites() {
  const writes = [];
  const runs = [
    { referral: { Solutions: ['HealthFirst', STAFF] }, scope: 'live' },
    { referral: { Solutions: ['HealthFirst'] }, scope: 'test' },
    { referral: { Solutions: ['eAssist'] }, scope: 'live' },
    // Three failed sends: the job gives up and records the tries on the referral.
    { referral: { Solutions: ['HealthFirst'] }, faults: [1, 2, 3].map((nth) => ({ op: 'send', nth, mode: 'fail' })), scope: 'live' },
  ];
  for (const { referral, faults, scope } of runs) {
    const raw = createFakeStore({ lists: lists(referral), faults });
    const store = {
      ...raw,
      async create(req) {
        writes.push({ op: 'create', list: req.list, keys: Object.keys(req.fields ?? {}) });
        return raw.create(req);
      },
      async patch(req) {
        writes.push({ op: 'patch', list: req.list, keys: Object.keys(req.fields ?? {}) });
        return raw.patch(req);
      },
    };
    for (let i = 0; i < 4; i += 1) {
      await runIntro({ store, now: new Date(Date.parse('2026-12-02T15:00:00Z') + i * 6 * 60_000), scope, clock: () => 0 });
    }
  }
  return writes;
}

// The worlds are fixed, so one run serves every test.
const WRITES = introWrites();

test('the intro job writes Service Cases, Referrals and Field Send Log, and gives up on a referral', async () => {
  const writes = await WRITES;
  const seen = new Set(writes.map((w) => `${w.op} ${w.list}`));
  for (const want of ['create Service Cases', 'patch Service Cases', 'patch Referrals', 'create Field Send Log', 'patch Field Send Log']) {
    assert.ok(seen.has(want), `no ${want} seen, so this test would not catch its permission going`);
  }
  const gaveUp = writes.some((w) => w.op === 'patch' && w.list === 'Referrals' && w.keys.includes('Intro_x0020_Tries'));
  assert.ok(gaveUp, 'no retry limit recorded, so this test would not catch Intro Tries permission going');
});

test('the built gateway allows every column the intro job creates or patches', async () => {
  assert.deepEqual(refused(await WRITES, builtRules()), []);
});

test('a Service Cases create column taken off the allow list fails the check', async () => {
  const rules = builtRules("rules['Service Cases']['create'].remove('Stage')");
  assert.deepEqual(refused(await WRITES, rules), ['create Service Cases Stage']);
});

test('all Service Cases create columns taken off fails it for each one', async () => {
  const rules = builtRules("rules['Service Cases']['create'] = []");
  const out = refused(await WRITES, rules);
  for (const col of ['Title', 'ReferralId', 'Owner', 'Receivername', 'Receiveremail', 'Service', 'Status', 'Dispatch', 'Stage', 'Test']) {
    assert.ok(out.includes(`create Service Cases ${col}`), col);
  }
});
