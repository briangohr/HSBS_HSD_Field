// Codex review of PR 76, P1: a TEST rehearsal through the gateway can create live Service Cases.
// The proof asked for: with TEST scope, a non-TEST control referral gets zero creates, zero patches
// and zero mail, while the TEST referral is worked end to end. TEST data only.
import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, test } from 'node:test';
import { createFakeStore } from './gateway-fake.mjs';
import { introJob, introScope } from './intro-job.mjs';
import { LOCK_TITLE, TEST_CURSOR_TITLE, runIntro } from './intro-run.mjs';
import { testOnlyStore } from './test-scope.mjs';

const T0 = Date.parse('2026-12-02T15:00:00Z');
const at = (minutes) => new Date(T0 + minutes * 60_000);
const SECRET = 'job-secret-0123456789';

const SETTINGS = [
  { Title: 'MailOwner', Value: 'owner@example.invalid' },
  { Title: 'IntroReplyTo', Value: 'reply@example.invalid' },
  { Title: 'IntroSignatureEmail', Value: 'sign@example.invalid' },
];
const ROUTING = [{ Title: 'HealthFirst', Primaryemail: 'hf@example.invalid', Primaryname: 'HF', Verified: true }];
const BASE = {
  Source: 'Rep app',
  Route: 'Direct to partner',
  Solutions: ['HealthFirst'],
  Created: '2026-12-02T14:50:00Z',
  Referring_x0020_Rep: 'Test Rep',
  Referring_x0020_Rep_x0020_Email: 'rep@example.invalid',
};
// Row 1 is the TEST referral, row 2 the real (non-TEST) control.
const TEST_REF = { ...BASE, Title: 'HSBS-F90', PracticeName: 'TEST North Side Dental', Test: true };
const REAL_REF = { ...BASE, Title: 'HSBS-F91', PracticeName: 'Control Practice', Test: false };

const world = ({ extraLog = [], cases = [] } = {}) =>
  createFakeStore({
    lists: {
      'Field Settings': SETTINGS,
      Routing: ROUTING,
      Referrals: [TEST_REF, REAL_REF],
      'Service Cases': cases,
      'Field Send Log': extraLog,
      'Rep Roster': [{ RepEmail: 'rep@example.invalid', Role: 'RM' }],
    },
  });

/** Records every write and send that reaches the store below the fence. */
function spy(store) {
  const log = { creates: [], patches: [], sends: [] };
  return {
    log,
    store: {
      read: (q) => store.read(q),
      create: (q) => (log.creates.push(q), store.create(q)),
      patch: (q) => (log.patches.push(q), store.patch(q)),
      send: (m) => (log.sends.push(m), store.send(m)),
      inspect: store.inspect,
    },
  };
}

const REAL_ID = 2;
const touchesReal = (log, store) => {
  const realCaseIds = new Set(store.inspect.rows('Service Cases').filter((c) => c.fields.ReferralId === REAL_ID).map((c) => c.id));
  return {
    creates: log.creates.filter((c) => c.fields.ReferralId === REAL_ID || String(c.fields.Title ?? '').startsWith('HSBS-F91')).length,
    patches: log.patches.filter((p) => (p.list === 'Referrals' && p.id === REAL_ID) || (p.list === 'Service Cases' && realCaseIds.has(p.id))).length,
    mails: log.sends.filter((m) => !m.subject.startsWith('[TEST] ') || m.html.includes('Control Practice')).length,
  };
};

describe('the request side: TEST scope unless INTRO_SCOPE is exactly live', () => {
  const keep = {};
  const KEYS = ['REP_APP_ENABLED', 'GATEWAY_ENABLED', 'INTRO_CODE_ENABLED', 'INTRO_CODE_DRY_RUN', 'INTRO_SCOPE', 'JOB_SECRET'];
  beforeEach(() => {
    for (const k of KEYS) keep[k] = process.env[k];
    Object.assign(process.env, { REP_APP_ENABLED: 'true', GATEWAY_ENABLED: 'true', INTRO_CODE_ENABLED: 'true', JOB_SECRET: SECRET });
    delete process.env.INTRO_CODE_DRY_RUN;
    delete process.env.INTRO_SCOPE;
  });
  afterEach(() => {
    for (const [k, v] of Object.entries(keep)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  });

  test('INTRO_SCOPE unset or anything but exactly live is test', () => {
    assert.equal(introScope(), 'test');
    for (const v of ['', 'Live', 'LIVE', 'true', 'yes', ' live', 'live ']) {
      process.env.INTRO_SCOPE = v;
      assert.equal(introScope(), 'test', JSON.stringify(v));
    }
    process.env.INTRO_SCOPE = 'live';
    assert.equal(introScope(), 'live');
  });

  test('Codex fixture: TEST and non-TEST referral, TEST scope. The control gets 0 creates, 0 patches, 0 mail', async () => {
    const fake = world();
    const { store, log } = spy(fake);
    for (let run = 0; run < 3; run += 1) {
      const res = await introJob({ secret: SECRET, store, now: at(run * 6) });
      assert.equal(res.status, 200);
      assert.equal(res.body.scope, 'test');
    }
    assert.deepEqual(touchesReal(log, fake), { creates: 0, patches: 0, mails: 0 });
    assert.deepEqual(fake.inspect.rows('Referrals')[1].fields, REAL_REF, 'the control row is untouched');
    // The TEST referral is worked end to end: one TEST case, one [TEST] mail, the stamp.
    const cases = fake.inspect.rows('Service Cases');
    assert.deepEqual(cases.map((c) => [c.fields.Title, c.fields.Test, c.fields.Status]), [['HSBS-F90 | HealthFirst', true, 'Sent']]);
    assert.equal(fake.inspect.sent.length, 1);
    assert.ok(fake.inspect.sent[0].subject.startsWith('[TEST] '));
    assert.equal(fake.inspect.rows('Referrals')[0].fields.Introduced_x0020_On, '2026-12-02');
    // Every write below the fence is a TEST row or the gateway's own log.
    for (const c of log.creates) assert.ok(c.list === 'Field Send Log' || (c.list === 'Service Cases' && c.fields.Test === true), c.list);
    for (const p of log.patches) assert.ok(['Field Send Log', 'Referrals', 'Service Cases'].includes(p.list), p.list);
  });

  test('dry run in TEST scope plans the TEST referral only', async () => {
    process.env.INTRO_CODE_DRY_RUN = 'true';
    const fake = world();
    const res = await introJob({ secret: SECRET, store: fake, now: at(0) });
    assert.deepEqual([res.body.scope, res.body.scanned, res.body.plan.create_case, fake.inspect.writes], ['test', 1, 1, 0]);
  });

  test('INTRO_SCOPE=live works both referrals', async () => {
    process.env.INTRO_SCOPE = 'live';
    const fake = world();
    const res = await introJob({ secret: SECRET, store: fake, now: at(0) });
    assert.deepEqual([res.body.scope, res.body.introduced], ['live', 2]);
    assert.equal(fake.inspect.rows('Service Cases').length, 2);
  });
});

describe('one lock for both scopes, a separate TEST cursor', () => {
  const lockRow = (fake) => fake.inspect.rows('Field Send Log').find((r) => r.fields.Title === LOCK_TITLE);
  const cursorRow = (fake) => fake.inspect.rows('Field Send Log').find((r) => r.fields.Title === TEST_CURSOR_TITLE);

  test('Codex PR 78 P1: a TEST run and a live run at once give one case and one mail', async () => {
    for (const lock of [[], [{ Title: LOCK_TITLE, Kind: 'lock', CaseId: 0, Tries: 0, Result: 'Free', LastTry: at(-60).toISOString() }]]) {
      const fake = world({ extraLog: lock });
      const answers = await Promise.all([runIntro({ store: fake, now: at(0) }), runIntro({ store: fake, now: at(0), scope: 'live' })]);
      assert.equal(answers.filter((a) => a.skipped === 'locked').length, 1, 'one run backs off');
      const testCases = fake.inspect.rows('Service Cases').filter((c) => c.fields.ReferralId === 1);
      assert.equal(testCases.length, 1);
      assert.equal(fake.inspect.sent.filter((m) => m.subject.startsWith('[TEST] ')).length, 1);
    }
  });

  test('a held lock stops a run in either scope', async () => {
    const held = { Title: LOCK_TITLE, Kind: 'lock', Result: 'Held', LastTry: at(-1).toISOString() };
    for (const scope of /** @type {const} */ (['test', 'live'])) {
      const fake = world({ extraLog: [held] });
      assert.equal((await runIntro({ store: fake, now: at(0), scope })).skipped, 'locked', scope);
      assert.equal(fake.inspect.rows('Service Cases').length, 0);
    }
  });

  test('a TEST run frees the lock but never moves the live cursor on it', async () => {
    const liveLock = { Title: LOCK_TITLE, Kind: 'lock', CaseId: 7, Tries: 3, Result: 'Free', LastTry: at(-60).toISOString() };
    const fake = world({ extraLog: [liveLock] });
    assert.equal((await runIntro({ store: fake, now: at(0) })).introduced, 1);
    const lock = lockRow(fake).fields;
    assert.deepEqual([lock.Result, lock.CaseId, lock.Tries], ['Free', 7, 3]);
    assert.deepEqual([cursorRow(fake).fields.CaseId, cursorRow(fake).fields.Kind], [1, 'cursor']);
    // The next TEST run resumes from its own cursor and reuses the row.
    await runIntro({ store: fake, now: at(6) });
    assert.equal(fake.inspect.rows('Field Send Log').filter((r) => r.fields.Title === TEST_CURSOR_TITLE).length, 1);
    assert.deepEqual([lockRow(fake).fields.CaseId, lockRow(fake).fields.Tries], [7, 3]);
  });

  test('a failed TEST cursor read never resets the saved cursor', async () => {
    const fake = world({ extraLog: [{ Title: TEST_CURSOR_TITLE, Kind: 'cursor', CaseId: 1, Tries: 0 }] });
    let reads = 0;
    const flaky = {
      ...fake,
      read: (q) => {
        if (q.list === 'Field Send Log' && q.where?.[0]?.value === TEST_CURSOR_TITLE && (reads += 1) === 1) {
          return Promise.reject(Object.assign(new Error('gateway: failed'), { kind: 'failed' }));
        }
        return fake.read(q);
      },
    };
    await assert.rejects(runIntro({ store: flaky, now: at(0) }));
    assert.equal(cursorRow(fake).fields.CaseId, 1);
    assert.equal(lockRow(fake).fields.Result, 'Free');
  });

  test('a scope other than test or live is refused before anything is read', async () => {
    const fake = world();
    await assert.rejects(runIntro({ store: fake, now: at(0), scope: /** @type {any} */ ('Live') }));
    assert.equal(fake.inspect.calls.length, 0);
  });
});

describe('the fence on its own', () => {
  const refused = { name: 'GatewayError', kind: 'not_allowed' };

  test('a flow that ignores the Test filter still hands back no real row', async () => {
    const fake = world();
    const deaf = { ...fake, read: (q) => fake.read({ ...q, where: (q.where ?? []).filter((c) => c.column !== 'Test') }) };
    const fenced = testOnlyStore(deaf);
    const { items } = await fenced.read({ list: 'Referrals' });
    assert.deepEqual(items.map((r) => r.id), [1]);
    await assert.rejects(fenced.patch({ list: 'Referrals', id: REAL_ID, etag: '"1"', fields: { Intro_x0020_Tries: 4 } }), refused);
  });

  test('reads ask the flow for Test rows and keep Test in a narrowed select', async () => {
    const seen = [];
    const fenced = testOnlyStore({ read: async (q) => (seen.push(q), { items: [], next: null }) });
    await fenced.read({ list: 'Service Cases', select: ['Title'], where: [{ column: 'Title', op: 'eq', value: 'x' }] });
    await fenced.read({ list: 'Routing' });
    assert.deepEqual(seen[0].select, ['Title', 'Test']);
    assert.deepEqual(seen[0].where.at(-1), { column: 'Test', op: 'eq', value: true });
    assert.deepEqual(seen[1], { list: 'Routing' }, 'lists with no live work to protect pass as asked');
  });

  test('creates: Service Cases only with Test true, the send log as before, nothing else', async () => {
    const fake = world();
    const fenced = testOnlyStore(fake);
    await assert.rejects(fenced.create({ list: 'Service Cases', fields: { Title: 'x', Test: false } }), refused);
    await assert.rejects(fenced.create({ list: 'Service Cases', fields: { Title: 'x' } }), refused);
    await assert.rejects(fenced.create({ list: 'Referrals', fields: { Title: 'x', Test: true } }), refused);
    await assert.rejects(fenced.create({ list: 'Routing', fields: { Title: 'x' } }), refused);
    await assert.rejects(fenced.create({ list: 'Field Settings', fields: { Title: 'x' } }), refused);
    assert.equal(fake.inspect.writes, 0);
    const made = await fenced.create({ list: 'Service Cases', fields: { Title: 'x', Test: true } });
    await fenced.patch({ list: 'Service Cases', id: made.id, etag: made.etag, fields: { Status: 'Sent' } });
    await fenced.create({ list: 'Field Send Log', fields: { Title: 'intro:1' } });
    assert.equal(fake.inspect.writes, 3);
  });

  test('patches: only a TEST row the fence saw, never the Test column, never another list', async () => {
    const fake = world({ cases: [{ Title: 'HSBS-F91 | HealthFirst', ReferralId: REAL_ID, Test: false }] });
    const fenced = testOnlyStore(fake);
    await assert.rejects(fenced.patch({ list: 'Referrals', id: 1, etag: '"1"', fields: { Intro_x0020_Tries: 1 } }), refused, 'not read yet');
    await fenced.read({ list: 'Referrals' });
    await fenced.read({ list: 'Service Cases' });
    await assert.rejects(fenced.patch({ list: 'Referrals', id: REAL_ID, etag: '"1"', fields: { Intro_x0020_Tries: 1 } }), refused);
    await assert.rejects(fenced.patch({ list: 'Service Cases', id: 1, etag: '"1"', fields: { Status: 'Sent' } }), refused, 'real case');
    await assert.rejects(fenced.patch({ list: 'Referrals', id: 1, etag: '"1"', fields: { Test: false } }), refused);
    await assert.rejects(fenced.patch({ list: 'Routing', id: 1, etag: '"1"', fields: { Greeting: 'x' } }), refused);
    assert.equal(fake.inspect.writes, 0);
    await fenced.patch({ list: 'Referrals', id: 1, etag: '"1"', fields: { Intro_x0020_Tries: 1 } });
    assert.equal(fake.inspect.writes, 1);
  });

  test('sends: only a [TEST] subject', async () => {
    const fake = world();
    const fenced = testOnlyStore(fake);
    const mail = (subject) => ({ to: ['owner@example.invalid'], cc: [], replyTo: '', subject, html: '' });
    for (const subject of ['New HealthFirst referral', 'TEST New', ' [TEST] New', '[test] New', undefined]) {
      await assert.rejects(fenced.send(mail(subject)), refused, String(subject));
    }
    assert.equal(fake.inspect.sent.length, 0);
    await fenced.send(mail('[TEST] New HealthFirst referral'));
    assert.equal(fake.inspect.sent.length, 1);
  });
});
