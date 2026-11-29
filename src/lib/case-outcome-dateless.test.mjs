// Signed r5 (11/28/2026): a park with no revisit date stays Parked and is flagged
// "Parked without a revisit date". It is never Closed Lost. Fixtures are TEST offices only.

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { DATELESS_PARK_FLAG, caseOutcome, referralOutcome } from './case-outcome.mjs';
import { decorateReferrals } from './track.mjs';
import { leadViews } from './rep-lead.mjs';
import { moneyForReferrals, summarizeEarnings } from './rep-earnings.mjs';

const TODAY = '2026-11-29';
const REASON = 'Parked without a revisit date';

/** One TEST referral with one HealthFirst case. */
const ref = (line) => ({ id: 'D0', practiceName: 'TEST D0 Dental', sentOn: '2026-11-02', lines: [{ company: 'HealthFirst', detail: '', updatedOn: '2026-11-20', ...line }] });

describe('signed r5: a dateless park stays Parked and is flagged', () => {
  test('the flag words are the signed cleanup item', () => {
    assert.equal(DATELESS_PARK_FLAG, REASON);
  });

  test('a hand-back with no revisit date is Parked and flagged, never Closed Lost', () => {
    for (const status of ['Hand back to HSBS', 'Returned to HSBS', 'Handed back', 'Held']) {
      for (const line of [{ status }, { status, parkedUntil: '' }, { partnerStatus: status }]) {
        const o = caseOutcome(line);
        assert.notEqual(o.outcome, 'lost', status);
        assert.equal(o.outcome, 'parked', status);
        assert.equal(o.closed, false, status);
        assert.equal(o.parked, true, status);
        assert.equal(o.flagged, true, status);
        assert.equal(referralOutcome({ lines: [line] }), 'parked', status);
      }
    }
  });

  test('Not moving forward stored with the dateless-park reason stays Parked, not Closed Lost', () => {
    const line = { status: 'Not moving forward', closedReason: REASON };
    const o = caseOutcome(line);
    assert.notEqual(o.outcome, 'lost');
    assert.equal(o.outcome, 'parked');
    assert.equal(o.closed, false);
    assert.equal(o.flagged, true);
    assert.equal(referralOutcome({ lines: [line] }), 'parked');

    const raw = ref(line);
    const track = decorateReferrals([raw], TODAY);
    assert.equal(track.referrals[0].bucket, 'parked');
    assert.equal(track.counts.closed, 0);
    assert.equal(track.counts.parked, 1);
    const lead = leadViews([raw], TODAY)[0];
    assert.equal(lead.tone, 'parked');
    assert.equal(lead.chip, 'Handed back to HSBS');
    assert.doesNotMatch(lead.chip, /closed/i);
    const money = moneyForReferrals([raw], [], TODAY).lines.D0;
    assert.equal(money, 'Handed back to HSBS. No pay is promised while HSBS has the lead.');
    assert.doesNotMatch(money, /closed/i);
    const summary = summarizeEarnings([], [raw]);
    assert.equal(summary.upTo, 0);
    assert.deepEqual(summary.pendingLines.map((l) => l.status), ['Handed back to HSBS. No pay is promised while HSBS has the lead.']);
  });

  test('a hand-back that has a revisit date stays Parked and is not flagged', () => {
    const o = caseOutcome({ status: 'Hand back to HSBS', parkedUntil: '2026-12-15' });
    assert.notEqual(o.outcome, 'lost');
    assert.equal(o.outcome, 'parked');
    assert.equal(o.flagged, false);
  });

  test('a real loss stays Closed Lost, and HSBS recording Closed Lost still ends a dateless park', () => {
    const plain = caseOutcome({ status: 'Not moving forward', closedReason: 'Price' });
    assert.equal(plain.outcome, 'lost');
    assert.equal(plain.flagged, false);
    for (const status of ['Closed Lost', 'Closed - Lost']) {
      const o = caseOutcome({ status, closedReason: REASON });
      assert.equal(o.outcome, 'lost', status);
      assert.equal(o.closed, true, status);
      assert.equal(o.flagged, false, status);
    }
  });
});
