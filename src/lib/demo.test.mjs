// The sealed /demo page (SPEC_SteveDemo r4, rebuilt 12/5/2026 on the real app screens): its
// switch, its Planned booking words, and the sample data run through the app's own code.
import assert from 'node:assert/strict';
import test from 'node:test';
import { addDays, bookingAfter, bookingBox, demoEnabled, firstName, offeredTimes, showDay } from './demo.mjs';
import { DEMO_SAMPLE, FIELD_NEW_ID, NEW_KINDS, PARTNER_STATES, QUIET_ID, RGM_NEW_ID, TOKENS, jordan, morgan, team } from './demo-data.mjs';
import { demoAnswers, demoPlans, listAnswer, stateKey, teamAnswer } from './demo-snapshots.mjs';
import { payTerms } from './rep-pay-plan.mjs';

const TODAY = '2026-12-05'; // a Saturday
const REP = 'Jordan Ellis';
const FORM = { company: 'HealthFirst', contact: 'Riley Chen', bestWay: 'Text', consent: true };
const SENT = { ...FORM, practice: 'Birchwood Family Dental', practiceType: '' };

test('the demo is on only with REP_APP_ENABLED and DEMO_ENABLED exactly true, and never on production', () => {
  assert.equal(demoEnabled({ REP_APP_ENABLED: 'true', DEMO_ENABLED: 'true' }), true);
  assert.equal(demoEnabled({ REP_APP_ENABLED: 'true', DEMO_ENABLED: 'true', VERCEL_ENV: 'preview' }), true);
  assert.equal(demoEnabled({ REP_APP_ENABLED: 'true', DEMO_ENABLED: 'true', VERCEL_ENV: 'production' }), false);
  assert.equal(demoEnabled({ REP_APP_ENABLED: 'true', DEMO_ENABLED: 'TRUE' }), false);
  assert.equal(demoEnabled({ REP_APP_ENABLED: 'true', DEMO_ENABLED: '1' }), false);
  assert.equal(demoEnabled({ REP_APP_ENABLED: 'true' }), false);
  assert.equal(demoEnabled({ DEMO_ENABLED: 'true' }), false);
  assert.equal(demoEnabled({}), false);
});

test('dates add across months and show as "Dec 7"', () => {
  assert.equal(addDays('2026-12-07', -8), '2026-11-29');
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(showDay('2026-12-07'), 'Dec 7');
});

test('offered times skip weekends: two slots on the next weekday, one on the day after', () => {
  assert.deepEqual(offeredTimes('2026-12-05'), ['Mon Dec 7, 10 AM', 'Mon Dec 7, 2 PM', 'Tue Dec 8, 9 AM']);
  assert.deepEqual(offeredTimes('2026-12-04'), ['Mon Dec 7, 10 AM', 'Mon Dec 7, 2 PM', 'Tue Dec 8, 9 AM']);
  assert.deepEqual(offeredTimes('2026-12-07'), ['Tue Dec 8, 10 AM', 'Tue Dec 8, 2 PM', 'Wed Dec 9, 9 AM']);
  assert.deepEqual(offeredTimes('2026-12-31'), ['Fri Jan 1, 10 AM', 'Fri Jan 1, 2 PM', 'Mon Jan 4, 9 AM']);
});

test('first name comes from the contact, and is empty for no contact', () => {
  assert.equal(firstName('  Riley   Chen '), 'Riley');
  assert.equal(firstName(''), '');
  assert.equal(firstName(undefined), '');
});

test('Planned booking box on Send: Text, Email, Call, no OK, no way picked, no name', () => {
  const times = ['Mon Dec 7, 10 AM', 'Mon Dec 7, 2 PM', 'Tue Dec 8, 9 AM'];
  assert.deepEqual(bookingBox(FORM, REP, TODAY), { line: 'HealthFirst texts Riley three times to pick from:', times });
  assert.deepEqual(bookingBox({ ...FORM, bestWay: 'Email' }, REP, TODAY), { line: 'HealthFirst emails Riley three times to pick from:', times });
  assert.deepEqual(bookingBox({ ...FORM, company: 'Staffing' }, REP, TODAY), { line: 'Direct Dental texts Riley three times to pick from:', times });
  assert.deepEqual(bookingBox({ ...FORM, bestWay: 'Call' }, REP, TODAY), { line: 'HealthFirst will call the office. No invite goes out.', times: [] });
  assert.deepEqual(bookingBox({ ...FORM, consent: false }, REP, TODAY), {
    line: "With the office's OK, HealthFirst offers three times for a short intro call.",
    times: [],
  });
  assert.deepEqual(bookingBox({ ...FORM, bestWay: '' }, REP, TODAY), {
    line: 'Pick how to reach them. Text or Email sends three times to pick from.',
    times: [],
  });
  assert.deepEqual(bookingBox({ ...FORM, contact: '' }, REP, TODAY), { line: "Add the customer's first name.", times: [] });
});

test('Planned words after a send: receipt, Track tag and lead steps, before and after the pick', () => {
  assert.deepEqual(bookingAfter(SENT, REP, TODAY), {
    receipt: 'HealthFirst texts Riley three times to pick from.',
    tag: 'Invite texted, waiting for Riley',
    steps: ['Invite texted to Riley Chen'],
  });
  assert.deepEqual(bookingAfter(SENT, REP, TODAY, 0), {
    receipt: 'HealthFirst texts Riley three times to pick from.',
    tag: 'Intro call booked: Mon Dec 7, 10 AM',
    steps: ['Invite texted to Riley Chen', 'Riley picked Mon Dec 7, 10 AM. Intro call booked'],
  });
  assert.deepEqual(bookingAfter({ ...SENT, bestWay: 'Email' }, REP, TODAY, 2).steps, [
    'Invite emailed to Riley Chen',
    'Riley picked Tue Dec 8, 9 AM. Intro call booked',
  ]);
  assert.equal(bookingAfter(SENT, REP, TODAY, 7).tag, 'Invite texted, waiting for Riley');
  const none = { receipt: '', tag: '', steps: [] };
  assert.deepEqual(bookingAfter({ ...SENT, bestWay: 'Call' }, REP, TODAY, 0), none);
  assert.deepEqual(bookingAfter({ ...SENT, consent: false }, REP, TODAY, 0), none);
});

test('Jordan opens with the design sheet money: $400 earned, $300 waiting, $100 paid', () => {
  const a = listAnswer(jordan(TODAY, '', 'none'), TODAY);
  assert.deepEqual(a.counts, { sent: 4, inProgress: 3, signed: 1, closed: 0, parked: 0 });
  assert.equal(a.money.summary.earned, 400);
  assert.equal(a.money.summary.waiting, 300);
  assert.equal(a.money.summary.paid, 100);
  assert.equal(a.money.summary.upTo, 100);
  assert.equal(a.terms, payTerms(true, demoPlans().plan, demoPlans().staffing));
  assert.match(a.terms, /\S/);
});

test('the quiet HealthFirst referral reads Sent, then nothing, flagged No update in 8 days', () => {
  const a = listAnswer(jordan(TODAY, '', 'none'), TODAY);
  const lead = a.leads.find((l) => l.id === QUIET_ID);
  assert.equal(lead.office, 'Cedar Point Smiles');
  assert.equal(lead.chip, 'Sent to HealthFirst');
  assert.equal(lead.stale, 'No update in 8 days.');
  assert.deepEqual(lead.steps, [{ on: 'Nov 27', label: 'Sent to HealthFirst' }]);
});

test('every lead history opens with Sent and runs in date order, with no intro email line', () => {
  for (const p of PARTNER_STATES) {
    for (const k of NEW_KINDS) {
      for (const lead of listAnswer(jordan(TODAY, p, k), TODAY).leads) {
        assert.match(lead.steps[0].label, /^Sent to /, `${p}|${k} ${lead.office}`);
        assert.ok(!lead.steps.some((s) => /intro email/i.test(s.label)), `${p}|${k} ${lead.office}`);
      }
    }
  }
  const raw = jordan(TODAY, 'Reached', 'none').referrals;
  for (const r of /** @type {any[]} */ (raw)) {
    const dates = (r.history ?? []).map((h) => h.date ?? h.on ?? '');
    assert.deepEqual(dates, [...dates].sort(), `${r.practice ?? r.id}`);
  }
});

test('HealthFirst saves Reached: the lead moves, $100 is earned today, and the stale flag goes', () => {
  const a = listAnswer(jordan(TODAY, 'Reached', 'none'), TODAY);
  const lead = a.leads.find((l) => l.id === QUIET_ID);
  assert.equal(lead.stale, '');
  assert.deepEqual(lead.steps, [
    { on: 'Nov 27', label: 'Sent to HealthFirst' },
    { on: 'Dec 5', label: 'HealthFirst talked with the doctor' },
  ]);
  assert.equal(a.money.summary.earned, 500);
  assert.equal(a.money.summary.waiting, 400);
  assert.equal(a.money.summary.paid, 100);
});

test('Not reached yet keeps the money and clears the stale flag', () => {
  const a = listAnswer(jordan(TODAY, 'Trying to reach', 'none'), TODAY);
  const lead = a.leads.find((l) => l.id === QUIET_ID);
  assert.equal(lead.stale, '');
  assert.equal(lead.steps.at(-1).label, 'HealthFirst is reaching out');
  assert.equal(a.money.summary.earned, 400);
});

test('a new referral shows under the typed names and adds to the count, never to earned money', () => {
  for (const k of ['hf', 'private', 'group']) {
    const a = listAnswer(jordan(TODAY, '', k), TODAY);
    assert.equal(a.counts.sent, 5, k);
    assert.equal(a.money.summary.earned, 400, k);
    const lead = a.leads.find((l) => l.id === FIELD_NEW_ID);
    assert.equal(lead.office, TOKENS.field.practice, k);
    assert.equal(lead.contact, TOKENS.field.contact, k);
  }
  const m = listAnswer(morgan(TODAY, 'hf'), TODAY);
  assert.equal(m.leads.find((l) => l.id === RGM_NEW_ID).office, TOKENS.rgm.practice);
});

test("Morgan's team: 7 referrals, 3 signed, $600 earned, $200 paid; Morgan's own $150", () => {
  const t = teamAnswer(team(TODAY, '', 'none'), TODAY);
  assert.deepEqual(t.tiles, { referrals: 7, signed: 3, earned: '$600', paid: '$200' });
  const text = JSON.stringify(t);
  assert.match(text, /You've earned \$150/);
  assert.match(text, /Paid \$50\. Awaiting payment \$100\./);
  const drew = t.team.find((m) => m.name === 'Drew Coleman');
  assert.match(JSON.stringify(drew), /No referral yet/);
  assert.equal(t.notSignedUp.length, 2);
});

test("the partner's save and Jordan's send reach Morgan's team", () => {
  assert.equal(teamAnswer(team(TODAY, 'Reached', 'none'), TODAY).tiles.earned, '$700');
  assert.equal(teamAnswer(team(TODAY, '', 'hf'), TODAY).tiles.referrals, 8);
});

test('one answer per demo state, for both phones', () => {
  const field = demoAnswers('field', TODAY);
  assert.equal(Object.keys(field.lists).length, PARTNER_STATES.length * NEW_KINDS.length);
  assert.ok(field.lists[stateKey('Reached', 'hf')]);
  assert.deepEqual(field.teams, {});
  const rgm = demoAnswers('rgm', TODAY);
  assert.deepEqual(Object.keys(rgm.lists), [...NEW_KINDS]);
  assert.equal(Object.keys(rgm.teams).length, PARTNER_STATES.length * NEW_KINDS.length);
  assert.equal(stateKey('', 'none'), 'none|none');
});

test('sample people only: 555 phones, .invalid emails, no real partner or rep address', () => {
  const text = JSON.stringify([DEMO_SAMPLE, jordan(TODAY, 'Reached', 'hf'), morgan(TODAY, 'group'), team(TODAY, 'Reached', 'hf')]);
  for (const phone of text.match(/\d{3}-\d{3}-\d{4}/g) ?? []) assert.match(phone, /^555-/, phone);
  for (const email of text.match(/[\w.+-]+@[\w.-]+/g) ?? []) assert.match(email, /\.invalid$/, email);
  assert.doesNotMatch(text, /henryschein\.com|healthfirst\.com|directdental/i);
});
