// Codex Field audit 11/28/2026, finding 2: Track's tiles, the lead screen and My Earnings
// read one case the same way, from one classifier on the signed mapping (LTI-SHARED-011 r4,
// signed by Brian 11/27/2026 9:04 PM ET). Fixtures are TEST offices only.

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { MAPPED_WORDS, caseOutcome, normalWord, referralOutcome, rungOf } from './case-outcome.mjs';
import { decorateReferrals } from './track.mjs';
import { leadViews } from './rep-lead.mjs';
import { moneyForReferrals, summarizeEarnings } from './rep-earnings.mjs';

const TODAY = '2026-11-28';

// The signed table, typed from LTI-SHARED-011 r4 (Proposed mapping, plus the four ruled
// words). A drift here is a mapping change and needs a new signed revision.
const SIGNED_TABLE = [
  ['sent', ['Received', 'Introduced', 'Introduced to Solution Company', 'New', 'Trying to reach', 'Attempting contact']],
  ['qualified', ['Reached', 'Connected', 'Yes', 'Qualified']],
  ['demo', ['Meeting set', 'Scheduled', 'Demo/Presentation']],
  ['quote', ['Proposal or agreement sent', 'Proposal sent', 'Quote Review', 'Order & Implementation']],
  ['won', ['Signed', 'Close won', 'Won', 'Closed - Won', 'Closed Won', 'Complete']],
  ['lost', ['Not moving forward', 'Close loss', 'Closed - Lost', 'Lost', 'Not a Fit', 'Closed Lost', 'Closed No Sale']],
  ['parked', ['Hand back to HSBS', 'Returned to HSBS', 'Handed back']],
];

describe('the signed mapping', () => {
  test('every signed word maps to its rung, in any letter case', () => {
    for (const [rung, words] of SIGNED_TABLE) {
      for (const word of words) {
        assert.equal(rungOf(word), rung, word);
        assert.equal(rungOf(word.toLowerCase()), rung, word.toLowerCase());
        assert.equal(rungOf(`  ${word.toUpperCase()}. `), rung, word.toUpperCase());
      }
    }
  });

  test('every word in the code table is a signed word or a marked Field alias', () => {
    const signed = new Set(SIGNED_TABLE.flatMap(([, words]) => words.map(normalWord)));
    const aliases = ['sent', 'reached the doctor', 'talked with the doctor', 'talked with the customer', 'demo set', 'meeting held', 'proposal', 'already a customer', 'handed back to hsbs', 'held', 'no change this week'];
    for (const word of Object.keys(MAPPED_WORDS)) assert.ok(signed.has(word) || aliases.includes(word), word);
  });

  test('activity and plain Closed name no rung', () => {
    assert.equal(rungOf('No change this week'), '');
    assert.equal(caseOutcome({ status: 'No change this week' }).unclassified, false);
    assert.equal(rungOf('Closed'), '');
    assert.equal(caseOutcome({ status: 'Closed' }).unclassified, true);
    assert.equal(caseOutcome({ status: 'Closed' }).closed, false);
    assert.equal(rungOf(''), '');
  });

  test('a meeting or sign date after the word does not change it', () => {
    assert.equal(rungOf('Meeting set for Nov 20, 2026'), 'demo');
    assert.equal(rungOf('Signed on Nov 14, 2026'), 'won');
    assert.equal(rungOf('Signed up for a demo'), '');
  });

  test('qualified follows decision 146: reached, with no Qualified No mark', () => {
    assert.equal(caseOutcome({ status: 'Reached' }).qualified, true);
    assert.equal(caseOutcome({ status: 'Meeting set' }).qualified, true);
    assert.equal(caseOutcome({ status: 'Meeting set', qualified: 'No' }).qualified, false);
    assert.equal(caseOutcome({ status: 'Trying to reach' }).qualified, false);
    // Qualified Yes stored is the Qualified rung, even with no stage.
    assert.deepEqual([caseOutcome({ status: '', qualified: 'Yes' }).rung, caseOutcome({ status: '', qualified: 'Yes' }).qualified], ['qualified', true]);
    // A qualified case that is later lost still counts as qualified.
    assert.deepEqual([caseOutcome({ status: 'Not moving forward', qualified: 'Yes' }).outcome, caseOutcome({ status: 'Not moving forward', qualified: 'Yes' }).qualified], ['lost', true]);
  });

  test('Qualified No closes a case only with Closed Reason Not qualified', () => {
    assert.equal(caseOutcome({ status: 'Meeting set', qualified: 'No' }).closed, false);
    assert.equal(caseOutcome({ status: 'Meeting set', qualified: 'No', closedReason: 'Not qualified' }).outcome, 'lost');
  });

  test('a referral is signed when any case is won and closed when every case is', () => {
    assert.equal(referralOutcome({ lines: [{ status: 'Meeting set' }, { status: 'complete' }] }), 'signed');
    assert.equal(referralOutcome({ lines: [{ status: 'Not moving forward' }, { status: 'Not a Fit' }] }), 'closed');
    // Signed r5: a hand-back is Parked, never Closed, even beside a lost case.
    assert.equal(referralOutcome({ lines: [{ status: 'Not moving forward' }, { status: 'Hand back to HSBS' }] }), 'parked');
    assert.equal(referralOutcome({ lines: [{ status: 'Meeting set' }, { status: 'Hand back to HSBS' }] }), 'inProgress');
    assert.equal(referralOutcome({ lines: [{ status: 'Not moving forward' }, { status: 'Closed' }] }), 'inProgress');
    assert.equal(referralOutcome({ lines: [] }), 'inProgress');
    assert.equal(referralOutcome({ closed: true, lines: [{ status: 'Meeting set' }] }), 'closed');
  });
});

/** One TEST referral with one HealthFirst case. */
const ref = (id, line) => ({ id, practiceName: `TEST ${id} Dental`, sentOn: '2026-11-02', lines: [{ company: 'HealthFirst', detail: '', updatedOn: '2026-11-20', ...line }] });

/** What each of the three views says about one referral. */
function views(raw) {
  const track = decorateReferrals([raw], TODAY).referrals[0];
  const lead = leadViews([raw], TODAY)[0];
  const summary = summarizeEarnings([], [raw]);
  const money = moneyForReferrals([raw], [], TODAY).lines[raw.id];
  return { bucket: track.bucket, chip: lead.chip, tone: lead.tone, earnings: summary.pendingLines.map((l) => l.status), upTo: summary.upTo, money };
}

const TONE = { signed: 'signed', closed: 'closed', parked: 'parked', inProgress: 'open' };

describe('one case, one reading on Track, the lead screen and My Earnings', () => {
  test('Codex row 1: lower-case close won is signed everywhere', () => {
    const v = views(ref('R1', { status: 'close won' }));
    assert.equal(v.bucket, 'signed');
    assert.equal(v.tone, TONE[v.bucket]);
    assert.equal(v.chip, 'Signed and billed');
    assert.deepEqual(v.earnings, []);
    assert.equal(v.upTo, 0);
    assert.match(v.money, /^Signed\./);
  });

  test('Codex row 2: Meeting set with Qualified No and no close reason stays open, and Earnings says why with no "Closed"', () => {
    const v = views(ref('R2', { status: 'Meeting set', qualified: 'No' }));
    assert.equal(v.bucket, 'inProgress');
    assert.equal(v.tone, TONE[v.bucket]);
    assert.equal(v.chip, 'Meeting set');
    assert.deepEqual(v.earnings, ['Not counted for pay while HealthFirst has the lead marked not qualified.']);
    assert.equal(v.upTo, 0);
    assert.equal(v.money, 'Not counted for pay while HealthFirst has the lead marked not qualified.');
    for (const words of [v.chip, ...v.earnings, v.money]) assert.doesNotMatch(words, /closed/i);
  });

  test('Complete is Closed Won everywhere', () => {
    const v = views(ref('R3', { status: 'Complete' }));
    assert.deepEqual([v.bucket, v.tone, v.chip, v.earnings], ['signed', 'signed', 'Signed and billed', []]);
    assert.match(v.money, /^Signed\./);
  });

  test('a hand-back is Parked under signed r5, never Closed, and promises no pay (post-merge P1a)', () => {
    for (const status of ['Hand back to HSBS', 'Returned to HSBS', 'Handed back', 'Held']) {
      const v = views(ref('R4', { status }));
      assert.deepEqual([v.bucket, v.tone, v.chip, v.earnings, v.upTo], ['parked', 'parked', 'Handed back to HSBS', ['Handed back to HSBS. No pay is promised while HSBS has the lead.'], 0], status);
      assert.equal(v.money, 'Handed back to HSBS. No pay is promised while HSBS has the lead.', status);
    }
  });

  test('Closed Lost words read closed everywhere', () => {
    for (const status of ['Not moving forward', 'Closed Lost', 'closed - lost', 'Not a Fit', 'Closed No Sale']) {
      const v = views(ref('R5', { status }));
      assert.equal(v.bucket, 'closed', status);
      assert.equal(v.tone, 'closed', status);
      assert.match(v.chip, /^Closed/, status);
      assert.deepEqual(v.earnings, [], status);
      assert.equal(v.money, 'Closed before any pay was earned.', status);
    }
  });

  test('a reached case with no stage after it is open and qualified, and Earnings waits on the qualify answer', () => {
    const raw = ref('R6', { status: 'Reached' });
    assert.equal(caseOutcome(raw.lines[0]).qualified, true);
    const v = views(raw);
    assert.deepEqual([v.bucket, v.tone, v.chip], ['inProgress', 'open', 'HealthFirst talked with the doctor']);
    // The default plan's words: reached, so only the qualify answer is still to come.
    assert.equal(v.earnings.length, 1);
    assert.match(v.earnings[0], /^Pending\. \$\d+ when HealthFirst confirms the lead qualifies\./);
    assert.match(v.money, /^\$\d+ when HealthFirst confirms the lead qualifies\./);
  });

  test('plain Closed is not an outcome: open everywhere, never shown as Closed', () => {
    const v = views(ref('R7', { status: 'Closed' }));
    assert.deepEqual([v.bucket, v.tone, v.chip], ['inProgress', 'open', "Waiting on HealthFirst's update"]);
    assert.equal(v.earnings.length, 1);
    assert.match(v.earnings[0], /^Pending\./);
    assert.doesNotMatch(v.money, /closed/i);
  });

  test('the bucket and the chip tone agree for every signed word', () => {
    for (const [, words] of SIGNED_TABLE) {
      for (const status of words) {
        const v = views(ref('R8', { status }));
        assert.equal(v.tone, TONE[v.bucket], status);
      }
    }
  });
});
