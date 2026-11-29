// Codex desk reviews after merge, 11/28/2026 (field-desk REQUEST_FieldClaude_Audit_F1_F2_
// PostMerge_Fixes_2026-11-28.md). Four read-side P1s, one test group each, every one with
// synthetic TEST input across Track, the lead screen and My Earnings:
//   PR 71 P1   the nested compatibility read skipped the 5,000-case bound
//   PR 72 P1a  a hand-back read as Closed (signed r5 keeps it Parked)
//   PR 72 P1b  "No change this week" with Talked To Doctor Yes lost its contact evidence
//   PR 72 P1c  referrals[].lines[].status still said plain Closed
// Read side only: earned amounts still come only from ledger rows.

import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { afterEach, beforeEach, describe, test } from 'node:test';
import { clearFlowCache } from './flow-cache.mjs';
import { CASE_READ_MAX, ReferralAppWriteError, attachCases, listReferrals, listTeam, nestedCaseCount } from './field-flow.mjs';
import { caseOutcome, referralOutcome } from './case-outcome.mjs';
import { decorateReferrals, sanitizeReferral } from './track.mjs';
import { leadViews } from './rep-lead.mjs';
import { moneyForReferrals, summarizeEarnings } from './rep-earnings.mjs';
import { findOpenDuplicate } from './rep-duplicate.mjs';

const TODAY = '2026-11-29';
const failed = (err) => err instanceof ReferralAppWriteError && err.status === 200;
const open = (i) => ({ company: 'HealthFirst', partnerStatus: 'Meeting set', updatedOn: `2026-11-${String(1 + (i % 20)).padStart(2, '0')}` });
const many = (n) => Array.from({ length: n }, (_, i) => open(i));

/** One TEST referral with one HealthFirst case. */
const ref = (id, line) => ({ id, practiceName: `TEST ${id} Dental`, sentOn: '2026-11-02', lines: [{ company: 'HealthFirst', detail: '', updatedOn: '2026-11-20', ...line }] });

/** What each view says about one referral. */
function views(raw, ledger = []) {
  const track = decorateReferrals([raw], TODAY);
  const lead = leadViews([raw], TODAY)[0];
  const summary = summarizeEarnings(ledger, [raw]);
  const money = moneyForReferrals([raw], ledger, TODAY).lines[raw.id];
  return { counts: track.counts, row: track.referrals[0], lead, summary, money };
}

describe('PR 71 P1: the 5,000-case bound holds on every read shape', () => {
  test(`${CASE_READ_MAX + 1} lines nested on one referral (older shape) is a failed read; ${CASE_READ_MAX} read`, () => {
    assert.throws(() => attachCases([{ id: 1, lines: many(CASE_READ_MAX + 1) }], undefined), failed);
    assert.throws(() => attachCases([{ id: 1, cases: many(CASE_READ_MAX + 1) }], undefined), failed);
    const ok = attachCases([{ id: 1, lines: many(CASE_READ_MAX) }], undefined);
    assert.equal(ok[0].lines.length, CASE_READ_MAX);
  });

  test('the bound counts across referrals, and nested lines plus top-level cases together', () => {
    const half = Math.ceil((CASE_READ_MAX + 1) / 2);
    assert.throws(() => attachCases([{ id: 1, lines: many(half) }, { id: 2, cases: many(half) }], undefined), failed);
    assert.throws(() => attachCases([{ id: 1, cases: many(3000) }], many(CASE_READ_MAX - 2999).map((l) => ({ ...l, referralId: 1 }))), failed);
    const out = attachCases([{ id: 1, cases: many(3000) }], many(CASE_READ_MAX - 3000).map((l) => ({ ...l, referralId: 1 })));
    assert.equal(out[0].cases.length, CASE_READ_MAX);
  });

  test('a referral sending both lines and cases counts the larger, whichever a reader keeps', () => {
    assert.equal(nestedCaseCount([{ id: 1, lines: many(3), cases: many(7) }, { id: 2, lines: many(2) }, null, { id: 3, cases: 'x' }]), 9);
    assert.throws(() => attachCases([{ id: 1, lines: many(10), cases: many(CASE_READ_MAX + 1) }], undefined), failed);
    assert.throws(() => attachCases([{ id: 1, lines: many(CASE_READ_MAX + 1), cases: many(10) }], undefined), failed);
  });

  test('an accepted reply keeps every case, slot 21 included, on Track, the lead screen and Earnings', () => {
    const lines = [...many(20).map((l) => ({ ...l, partnerStatus: 'Not moving forward' })), { company: 'HealthFirst', partnerStatus: 'Signed', updatedOn: '2026-11-21' }];
    const [raw] = attachCases([{ id: 'HSBS-F971', practiceName: 'TEST Slot Dental', sentOn: '2026-11-01', lines }], undefined);
    const v = views(raw);
    assert.equal(v.row.lines.length, 21);
    assert.equal(v.row.bucket, 'signed');
    assert.equal(v.lead.tone, 'signed');
    assert.match(v.money, /^Signed\./);
  });

  describe('through the flow', () => {
    const ENV = ['FIELD_FLOW_URL', 'REP_APP_ENABLED'];
    const saved = Object.fromEntries(ENV.map((k) => [k, process.env[k]]));
    let server;
    beforeEach(() => {
      process.env.REP_APP_ENABLED = 'true';
    });
    afterEach(async () => {
      for (const k of ENV) {
        if (saved[k] === undefined) delete process.env[k];
        else process.env[k] = saved[k];
      }
      clearFlowCache();
      if (server) await new Promise((r) => { server.closeAllConnections?.(); server.close(r); });
      server = null;
    });
    const flow = (value) =>
      new Promise((resolve) => {
        server = createServer(async (req, res) => {
          for await (const _ of req);
          res.writeHead(200, { 'content-type': 'application/json' });
          res.end(JSON.stringify(value));
        });
        server.listen(0, '127.0.0.1', () => {
          process.env.FIELD_FLOW_URL = `http://127.0.0.1:${server.address().port}/flow`;
          resolve();
        });
      });
    const KEY = `join_${'k'.repeat(30)}`;
    const slim = (n) => Array.from({ length: n }, () => ({ company: 'HealthFirst' }));

    test(`list: ${CASE_READ_MAX + 1} nested lines fail the read; ${CASE_READ_MAX} read`, async () => {
      await flow({ referrals: [{ id: 1, lines: slim(CASE_READ_MAX + 1) }] });
      await assert.rejects(listReferrals(KEY), failed);
      await new Promise((r) => { server.closeAllConnections?.(); server.close(r); });
      clearFlowCache();
      await flow({ referrals: [{ id: 1, lines: slim(CASE_READ_MAX) }] });
      const out = await listReferrals(KEY);
      assert.equal(out[0].lines.length, CASE_READ_MAX);
    });

    test(`team: a member with ${CASE_READ_MAX + 1} nested lines and no member cases fails the call`, async () => {
      await flow({ team: [{ signedUp: true, name: 'TEST Rep A', referrals: [{ id: 1, cases: slim(CASE_READ_MAX + 1) }], rows: [] }], managerRows: [] });
      await assert.rejects(listTeam(KEY), failed);
    });
  });
});

describe('PR 72 P1a: a hand-back stays Parked (signed r5), never Closed', () => {
  for (const status of ['Hand back to HSBS', 'Returned to HSBS', 'Handed back', 'Held', 'hand back to hsbs']) {
    test(`${status}: Parked on Track, not "nothing more to do" on the lead screen, not Closed on Earnings`, () => {
      const o = caseOutcome({ status });
      assert.deepEqual([o.outcome, o.closed, o.parked], ['parked', false, true]);
      const v = views(ref('P1', { status }));
      // Track: its own bucket and count, never Closed, never In progress.
      assert.equal(v.row.bucket, 'parked');
      assert.deepEqual(v.counts, { sent: 1, inProgress: 0, signed: 0, closed: 0, parked: 1 });
      assert.equal(v.row.lines[0].status, 'Handed back to HSBS');
      assert.equal(v.row.staleText, '');
      // Lead screen.
      assert.equal(v.lead.chip, 'Handed back to HSBS');
      assert.equal(v.lead.tone, 'parked');
      assert.equal(v.lead.stale, '');
      assert.equal(v.lead.next, 'What happens next: HSBS has this lead back and decides the next step.');
      assert.doesNotMatch(v.lead.next, /nothing more/i);
      for (const s of v.lead.steps) assert.doesNotMatch(s.label, /closed/i);
      // Earnings: no promise, no "Up to", never Closed.
      assert.equal(v.summary.upTo, 0);
      assert.deepEqual(v.summary.pendingLines.map((l) => l.status), ['Handed back to HSBS. No pay is promised while HSBS has the lead.']);
      assert.equal(v.money, 'Handed back to HSBS. No pay is promised while HSBS has the lead.');
      for (const words of [v.money, ...v.summary.pendingLines.map((l) => l.label)]) {
        assert.doesNotMatch(words, /closed/i);
        assert.doesNotMatch(words, /\$\d/);
      }
    });
  }

  test('an earned Reached award on a handed-back lead keeps its amount from the ledger and promises no sign award', () => {
    const rows = [{ referralId: 'P2', practiceName: 'TEST P2 Dental', event: 'Reached', amount: 100, earnedOn: '2026-11-10', status: 'Waiting', company: 'HealthFirst' }];
    const v = views(ref('P2', { status: 'Hand back to HSBS', qualified: 'Yes' }), rows.map((r) => ({ ...r, practiceType: '', paidOn: '', voidReason: '', disputed: false })));
    assert.equal(v.money, '$100 earned Nov 10.');
    assert.doesNotMatch(v.money, /if they sign|closed/i);
    assert.equal(v.summary.earned, 100);
    assert.equal(v.summary.upTo, 0);
  });

  test('a hand-back beside an open case keeps the referral open; beside a lost case it is Parked', () => {
    assert.equal(referralOutcome({ lines: [{ status: 'Meeting set' }, { status: 'Hand back to HSBS' }] }), 'inProgress');
    assert.equal(referralOutcome({ lines: [{ status: 'Not moving forward' }, { status: 'Hand back to HSBS' }] }), 'parked');
  });

  test('HSBS recording Closed Lost on the case ends it: then it reads Closed', () => {
    const v = views(ref('P3', { status: 'Closed Lost' }));
    assert.equal(v.row.bucket, 'closed');
    assert.equal(v.lead.tone, 'closed');
  });

  test('the duplicate warning still treats a handed-back case as not open, as before', () => {
    const list = [ref('P4', { status: 'Hand back to HSBS' })];
    assert.equal(findOpenDuplicate(list, { company: 'HealthFirst', practiceName: 'TEST P4 Dental' }, TODAY), null);
  });
});

describe('PR 72 P1b: case-level Talked To Doctor Yes is contact evidence', () => {
  const raw = () => ref('B1', { partnerStatus: 'No change this week', talkedToDoctor: 'Yes' });

  test('the classifier: reached and Qualified under decision 146', () => {
    const o = caseOutcome(raw().lines[0]);
    assert.deepEqual([o.rung, o.reached, o.contacted, o.qualified, o.closed], ['qualified', true, true, true, false]);
    // A Qualified No mark still stops it qualifying.
    assert.equal(caseOutcome({ ...raw().lines[0], qualified: 'No' }).qualified, false);
    // Talked To Doctor "Not yet" proves nothing.
    assert.equal(caseOutcome({ partnerStatus: 'No change this week', talkedToDoctor: 'Not yet, still trying' }).reached, false);
  });

  test('Track keeps the case field; Track and the lead screen read it open', () => {
    const v = views(raw());
    assert.equal(v.row.bucket, 'inProgress');
    assert.equal(v.lead.tone, 'open');
    assert.equal(v.lead.chip, 'HealthFirst is working on it');
  });

  test('Earnings words it as reached: only the qualify answer is still to come, and nothing is earned', () => {
    const v = views(raw());
    assert.match(v.money, /^\$\d+ when HealthFirst confirms the lead qualifies\./);
    assert.doesNotMatch(v.money, /reaches them/);
    assert.equal(v.summary.pendingLines.length, 1);
    assert.match(v.summary.pendingLines[0].status, /^Pending\. \$\d+ when HealthFirst confirms the lead qualifies\./);
    assert.equal(v.summary.earned, 0);
  });

  test('the field survives the one case read (top-level cases)', () => {
    const [joined] = attachCases([{ id: 7, practiceName: 'TEST B2 Dental', sentOn: '2026-11-02' }], [{ referralId: 7, company: 'HealthFirst', partnerStatus: 'No change this week', talkedToDoctor: 'Yes' }]);
    const line = sanitizeReferral(joined).lines[0];
    assert.equal(line.talkedToDoctor, 'Yes');
    assert.equal(caseOutcome(line).reached, true);
    const money = moneyForReferrals([joined], [], TODAY).lines['7'];
    assert.match(money, /^\$\d+ when HealthFirst confirms the lead qualifies\./);
  });
});

describe('PR 72 P1c: lines[].status never says plain Closed for a word the mapping does not hold', () => {
  for (const status of ['Closed', 'closed', 'CLOSED']) {
    test(`${status}: Track line, tile and lead screen agree`, () => {
      const v = views(ref('C1', { status }));
      assert.equal(v.row.bucket, 'inProgress');
      assert.equal(v.row.lines[0].status, "Waiting on HealthFirst's update");
      assert.equal(v.lead.chip, "Waiting on HealthFirst's update");
      assert.doesNotMatch(v.money, /closed/i);
    });
  }

  test("a staffing line names Direct Dental in its waiting words", () => {
    const raw = { id: 'C2', practiceName: 'TEST C2 Dental', sentOn: '2026-11-02', lines: [{ company: 'HS Staffing / Recruiting Services (including GoTu)', solutions: 'HS Staffing / Recruiting Services (including GoTu)', status: 'Closed' }] };
    const v = views(raw);
    assert.equal(v.row.lines[0].status, "Waiting on Direct Dental's update");
    assert.equal(v.lead.chip, "Waiting on Direct Dental's update");
  });

  test('mapped words keep their display words; won reads Won; lost keeps its words', () => {
    const t = decorateReferrals([ref('C3', { status: 'Meeting set' }), ref('C4', { status: 'complete' }), ref('C5', { status: 'Not moving forward' })], TODAY);
    const byId = Object.fromEntries(t.referrals.map((r) => [r.id, r.lines[0].status]));
    assert.deepEqual(byId, { C3: 'Meeting set', C4: 'Won', C5: 'Not moving forward' });
  });
});

// Codex desk review of PR 73 head 1a7dd53 (11/29/2026), three more read-side P1s.
describe('PR 73 desk review P1 1: a parked case beside an open sibling promises no pay', () => {
  const ST = 'HS Staffing / Recruiting Services (including GoTu)';
  const raw = () => ({
    id: 'D1',
    practiceName: 'TEST D1 Dental',
    sentOn: '2026-11-02',
    lines: [
      { company: 'HealthFirst', status: 'Hand back to HSBS', updatedOn: '2026-11-20' },
      { company: ST, solutions: ST, status: 'Meeting set', updatedOn: '2026-11-21' },
    ],
  });

  test('the referral stays In progress on Track; the lead screen names the hand-back, never Closed', () => {
    const v = views(raw());
    assert.equal(v.row.bucket, 'inProgress');
    assert.deepEqual(v.row.lines.map((l) => l.status), ['Handed back to HSBS', 'Meeting set']);
    assert.equal(v.lead.chip, 'Handed back to HSBS');
    assert.equal(v.lead.tone, 'open');
    assert.doesNotMatch(v.lead.next, /nothing more/i);
  });

  test('Earnings: no Pending award, no sign promise, no "Up to", on the card or My Earnings', () => {
    const v = views(raw());
    assert.equal(v.summary.upTo, 0);
    assert.deepEqual(v.summary.pendingLines.map((l) => l.status), ['Handed back to HSBS. No pay is promised while HSBS has the lead.']);
    assert.equal(v.money, 'Handed back to HSBS. No pay is promised while HSBS has the lead.');
    for (const words of [v.money, ...v.summary.pendingLines.map((l) => l.label)]) {
      assert.doesNotMatch(words, /\$\d|if they sign|Pending\./);
    }
  });

  test('an earned ledger line on it is kept, with no sign promise after it', () => {
    const rows = [{ company: 'HealthFirst', practiceType: '', referralId: 'D1', practiceName: 'TEST D1 Dental', event: 'Reached', amount: 100, earnedOn: '2026-11-10', status: 'Waiting', paidOn: '', voidReason: '', disputed: false }];
    const v = views(raw(), rows);
    assert.equal(v.money, '$100 earned Nov 10.');
    assert.equal(v.summary.earned, 100);
    assert.equal(v.summary.lines.length, 1);
    assert.equal(v.summary.upTo, 0);
  });
});

describe('PR 73 desk review P1 2: an explicit hand-back wins over the old closed flag', () => {
  test('a hand-back case with referral closed true reads Parked on Track, the lead screen and Earnings', () => {
    const raw = { ...ref('F1', { status: 'Hand back to HSBS' }), closed: true };
    assert.equal(referralOutcome(raw), 'parked');
    const v = views(raw);
    assert.equal(v.row.bucket, 'parked');
    assert.deepEqual(v.counts, { sent: 1, inProgress: 0, signed: 0, closed: 0, parked: 1 });
    assert.equal(v.lead.chip, 'Handed back to HSBS');
    assert.equal(v.lead.tone, 'parked');
    assert.equal(v.money, 'Handed back to HSBS. No pay is promised while HSBS has the lead.');
    assert.doesNotMatch(v.money, /closed/i);
  });

  test('the flag still closes a referral with no hand-back (legacy cases)', () => {
    assert.equal(referralOutcome({ closed: true, lines: [{ status: 'Meeting set' }] }), 'closed');
    assert.equal(referralOutcome({ closed: true, lines: [] }), 'closed');
    const v = views({ ...ref('F2', { status: 'Already a customer' }), closed: true });
    assert.equal(v.row.bucket, 'closed');
    assert.equal(v.money, 'Closed before any pay was earned.');
  });

  test('a recorded loss beside a hand-back with the flag reads Parked; HSBS loss on the hand-back closes it', () => {
    assert.equal(referralOutcome({ closed: true, lines: [{ status: 'Not moving forward' }, { status: 'Hand back to HSBS' }] }), 'parked');
    assert.equal(referralOutcome({ closed: true, lines: [{ status: 'Not moving forward' }, { status: 'Closed Lost' }] }), 'closed');
  });
});

describe('PR 73 desk review P1 3: contact never lifts a Qualified No case to the Qualified rung', () => {
  test('No change this week, Talked To Doctor Yes, Qualified No: reached, not qualified, no Qualified rung', () => {
    const o = caseOutcome({ partnerStatus: 'No change this week', talkedToDoctor: 'Yes', qualified: 'No' });
    assert.deepEqual([o.rung, o.reached, o.contacted, o.qualified, o.notQualifiedMark, o.closed], ['', true, true, false, true, false]);
  });

  test('the same case with Qualified Yes, or no answer, is on the Qualified rung', () => {
    assert.equal(caseOutcome({ partnerStatus: 'No change this week', talkedToDoctor: 'Yes', qualified: 'Yes' }).rung, 'qualified');
    assert.equal(caseOutcome({ partnerStatus: 'No change this week', talkedToDoctor: 'Yes' }).rung, 'qualified');
  });

  test('a stage the partner named stands over a Qualified No mark', () => {
    const o = caseOutcome({ partnerStatus: 'Meeting set', talkedToDoctor: 'Yes', qualified: 'No' });
    assert.deepEqual([o.rung, o.reached, o.qualified], ['demo', true, false]);
  });

  test('Track, the lead screen and Earnings: open, and Earnings says why it is not counted', () => {
    const v = views(ref('Q1', { partnerStatus: 'No change this week', talkedToDoctor: 'Yes', qualified: 'No' }));
    assert.equal(v.row.bucket, 'inProgress');
    assert.equal(v.lead.tone, 'open');
    assert.equal(v.money, 'Not counted for pay while HealthFirst has the lead marked not qualified.');
    assert.equal(v.summary.upTo, 0);
  });
});
