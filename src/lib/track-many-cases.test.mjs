// Codex Field audit 11/28/2026, finding 1: Track must keep every case line on a referral.
// The read already refuses more than 5,000 case lines (CASE_READ_MAX in field-flow.mjs), so
// the sanitizer keeps all of them. A cap of 20 per referral put a signed case in slot 21 in
// In progress, and could read a referral as closed while its 21st case was still open.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { attachCases } from './field-flow.mjs';
import { decorateReferrals, sanitizeReferral } from './track.mjs';
import { leadViews } from './rep-lead.mjs';
import { summarizeEarnings } from './rep-earnings.mjs';
import { findOpenDuplicate } from './rep-duplicate.mjs';

const TODAY = '2026-11-28';

/** n open lines, then `last` in slot n + 1. */
function referral(n, last, extra = {}) {
  const lines = Array.from({ length: n }, (_, i) => ({ company: 'HealthFirst', status: 'Meeting set', updatedOn: `2026-11-${String(1 + (i % 20)).padStart(2, '0')}` }));
  return { id: 'HSBS-F900', practiceName: 'TEST Many Cases Dental', sentOn: '2026-11-01', lines: [...lines, last], ...extra };
}

test('a signed case in slot 21 counts as signed', () => {
  const raw = referral(20, { company: 'HealthFirst', status: 'Signed', updatedOn: '2026-11-25' });
  assert.equal(sanitizeReferral(raw).lines.length, 21);
  const view = decorateReferrals([raw], TODAY);
  assert.deepEqual(view.counts, { sent: 1, inProgress: 0, signed: 1, closed: 0, parked: 0 });
  assert.equal(view.referrals[0].bucket, 'signed');
  assert.equal(view.referrals[0].lines.length, 21);
  assert.equal(view.referrals[0].lines[20].status, 'Signed');
});

test('an open case in slot 21 keeps a referral in progress when the first 20 are closed', () => {
  const closed = Array.from({ length: 20 }, () => ({ company: 'HealthFirst', status: 'Not moving forward' }));
  const raw = { id: 'HSBS-F901', practiceName: 'TEST Open Late Dental', sentOn: '2026-11-01', lines: [...closed, { company: 'HealthFirst', status: 'Meeting set' }] };
  const view = decorateReferrals([raw], TODAY);
  assert.equal(view.referrals[0].bucket, 'inProgress');
  assert.deepEqual(view.counts, { sent: 1, inProgress: 1, signed: 0, closed: 0, parked: 0 });
});

test('a closed case in slot 21 closes a referral whose first 20 cases are closed', () => {
  const closed = Array.from({ length: 21 }, () => ({ company: 'HealthFirst', status: 'Not moving forward' }));
  const view = decorateReferrals([{ id: 'HSBS-F902', sentOn: '2026-11-01', lines: closed }], TODAY);
  assert.equal(view.referrals[0].bucket, 'closed');
});

test('cases sent beside the referrals (one case read) keep slot 21 too', () => {
  const referrals = [{ id: 12, title: 'HSBS-F12', practiceName: 'TEST Case Join Dental', sentOn: '2026-11-01' }];
  const cases = [
    ...Array.from({ length: 20 }, () => ({ referralId: 12, company: 'HealthFirst', partnerStatus: 'Trying to reach' })),
    { referralId: 12, company: 'HealthFirst', partnerStatus: 'Signed' },
  ];
  const joined = attachCases(referrals, cases);
  const view = decorateReferrals(joined, TODAY);
  assert.equal(view.counts.signed, 1);
  assert.equal(view.referrals[0].lines.length, 21);
});

test('lead screen, Earnings and the duplicate check read slot 21 the same way as the tiles', () => {
  const raw = referral(20, { company: 'HealthFirst', status: 'Signed', updatedOn: '2026-11-25' });
  const [lead] = leadViews([raw], TODAY);
  assert.equal(lead.tone, 'signed');
  // Signed: no Pending line on My Earnings for an office that already signed.
  const money = summarizeEarnings([], [raw]);
  assert.equal(money.pendingLines.length, 0);
  // A signed referral is not an open duplicate.
  assert.equal(findOpenDuplicate([raw], { company: 'HealthFirst', practiceName: 'TEST Many Cases Dental' }, TODAY), null);
});

test('a referral with no lines still reads as before', () => {
  const view = decorateReferrals([{ id: 'HSBS-F903', sentOn: '2026-11-01' }], TODAY);
  assert.equal(view.referrals[0].bucket, 'inProgress');
  assert.deepEqual(view.referrals[0].lines, []);
});
