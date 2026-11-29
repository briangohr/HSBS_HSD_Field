// Signed r5: a dateless park stays Parked and is flagged on the Track read.
// These go through the 1F case join, the sanitizer and Track, not the classifier.

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { attachCases } from './field-flow.mjs';
import { decorateReferrals, sanitizeReferral } from './track.mjs';
import { leadViews } from './rep-lead.mjs';

const TODAY = '2026-11-29';
const FLAG = 'Parked without a revisit date';

/** One TEST case, joined the way 1F sends cases, then sanitized and drawn on Track. */
function read(n, line) {
  const [joined] = attachCases(
    [{ id: n, title: `HSBS-F${n}`, practiceName: `TEST ${n} Dental`, sentOn: '2026-11-02' }],
    [{ referralId: n, company: 'HealthFirst', updatedOn: '2026-11-20', ...line }],
  );
  return {
    clean: sanitizeReferral(joined),
    row: decorateReferrals([joined], TODAY).referrals[0],
    lead: leadViews([joined], TODAY)[0],
  };
}

describe('signed r5 cleanup flag on the Track read', () => {
  test('a dated hand-back is Parked and not flagged, a dateless one is Parked and flagged, Closed Lost is closed', () => {
    const dated = read(41, { partnerStatus: 'Hand back to HSBS', parkedUntil: '2026-12-15' });
    assert.equal(dated.clean.lines[0].parkedUntil, '2026-12-15');
    assert.equal(dated.row.bucket, 'parked');
    assert.equal(dated.row.lines[0].status, 'Handed back to HSBS');
    assert.equal('flag' in dated.row.lines[0], false);
    assert.equal(dated.lead.tone, 'parked');
    assert.equal(dated.lead.chip, 'Handed back to HSBS');
    assert.equal('flag' in dated.lead, false);

    const none = read(42, { partnerStatus: 'Returned to HSBS', parkedUntil: '' });
    assert.equal(none.clean.lines[0].parkedUntil, undefined);
    assert.equal(none.row.bucket, 'parked');
    assert.equal(none.row.lines[0].status, 'Handed back to HSBS');
    assert.equal(none.row.lines[0].flag, FLAG);
    assert.equal(none.lead.tone, 'parked');
    assert.equal(none.lead.chip, 'Handed back to HSBS');
    assert.equal(none.lead.flag, FLAG);

    const lost = read(43, { partnerStatus: 'Closed Lost' });
    assert.equal(lost.row.bucket, 'closed');
    assert.equal(lost.lead.tone, 'closed');
    assert.equal('flag' in lost.row.lines[0], false);
    assert.equal('flag' in lost.lead, false);
    assert.match(lost.lead.chip, /^Closed/);
  });

  test('a dateless hand-back on the second partner case shows the cleanup words on the Track screen', () => {
    const [joined] = attachCases(
      [{ id: 46, title: 'HSBS-F46', practiceName: 'TEST 46 Dental', sentOn: '2026-11-02' }],
      [
        { referralId: 46, company: 'HealthFirst', partnerStatus: 'Hand back to HSBS', parkedUntil: '2026-12-15', updatedOn: '2026-11-20' },
        { referralId: 46, company: 'Direct Dental', partnerStatus: 'Handed back', updatedOn: '2026-11-21' },
      ],
    );
    const lead = leadViews([joined], TODAY)[0];
    assert.equal(lead.cases.length, 2);
    assert.equal(lead.cases[0].company, 'HealthFirst');
    assert.equal(lead.cases[0].status, 'Handed back to HSBS');
    assert.equal('flag' in lead.cases[0], false);
    assert.equal(lead.cases[1].company, 'Direct Dental');
    assert.equal(lead.cases[1].flag, FLAG);
    assert.equal(`${lead.cases[1].company}. ${lead.cases[1].flag}`, `Direct Dental. ${FLAG}`);
  });

  test('a stored dateless park stays Parked and flagged; Closed Lost with that reason still closes', () => {
    const parked = read(44, { partnerStatus: 'Not moving forward', closedReason: FLAG });
    assert.equal(parked.row.bucket, 'parked');
    assert.equal(parked.row.lines[0].flag, FLAG);
    assert.equal(parked.lead.flag, FLAG);
    const ended = read(45, { partnerStatus: 'Closed Lost', closedReason: FLAG });
    assert.equal(ended.row.bucket, 'closed');
    assert.equal('flag' in ended.row.lines[0], false);
    assert.equal(ended.lead.tone, 'closed');
  });
});
