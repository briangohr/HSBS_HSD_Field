// The sealed /demo page's switch, example story and state changes (SPEC_SteveDemo r4).
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEMO_PARTNER_KEYS,
  QUIET_DAYS,
  addDays,
  bookIntro,
  demoEnabled,
  demoStory,
  offeredTimes,
  quietDays,
  saveStatus,
  showDay,
  teamView,
  tiles,
} from './demo.mjs';

const TODAY = '2026-12-07'; // a Monday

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

test('dates: days add across months, and show as "Dec 7"', () => {
  assert.equal(addDays('2026-12-07', -8), '2026-11-29');
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(showDay('2026-12-07'), 'Dec 7');
});

test('the story opens with one quiet HealthFirst referral, 8 days without an update', () => {
  const s = demoStory(TODAY);
  const quiet = s.referrals.filter((r) => quietDays(r, TODAY) >= QUIET_DAYS);
  assert.equal(quiet.length, 1);
  assert.equal(quiet[0].partnerKey, 'HealthFirst');
  assert.equal(quietDays(quiet[0], TODAY), 8);
});

test('only partners the Field app sends to are shown: HealthFirst and Direct Dental', () => {
  assert.deepEqual([...DEMO_PARTNER_KEYS], ['HealthFirst', 'Staffing']);
  for (const r of demoStory(TODAY).referrals) assert.ok(DEMO_PARTNER_KEYS.includes(r.partnerKey), r.practice);
});

test('the story holds no pay amounts, phone numbers or email addresses', () => {
  const text = JSON.stringify(demoStory(TODAY));
  assert.doesNotMatch(text, /\$|\d{3}-\d{3}-\d{4}|@/);
});

test('a partner save changes the status, dates it today and adds one history line', () => {
  const s = demoStory(TODAY);
  const id = s.referrals.find((r) => quietDays(r, TODAY) >= QUIET_DAYS).id;
  const first = saveStatus(s, id, 'Reached the customer', TODAY);
  assert.equal(first.changed, true);
  const r = first.state.referrals.find((x) => x.id === id);
  assert.equal(r.status, 'Reached the customer');
  assert.equal(r.lastUpdate, TODAY);
  assert.equal(quietDays(r, TODAY), 0);
  assert.deepEqual(r.history.at(-1), { date: TODAY, text: 'HealthFirst: Reached the customer' });
  assert.equal(r.history.length, s.referrals.find((x) => x.id === id).history.length + 1);
  // The story itself is not changed.
  assert.notEqual(s.referrals.find((x) => x.id === id).status, 'Reached the customer');
});

test('a second Save of the same status adds no second line', () => {
  const s = demoStory(TODAY);
  const id = s.referrals[0].id;
  const once = saveStatus(s, id, 'Reached the customer', TODAY).state;
  const twice = saveStatus(once, id, 'Reached the customer', TODAY);
  assert.equal(twice.changed, false);
  assert.equal(twice.state, once);
});

test('tiles count sent, with the partner, signed and quiet', () => {
  const s = demoStory(TODAY);
  const t = tiles(s, TODAY);
  assert.equal(t.sent, s.referrals.length);
  assert.equal(t.quiet, 1);
  assert.equal(t.signed, 1);
  const after = saveStatus(s, s.referrals[0].id, 'Reached the customer', TODAY).state;
  assert.equal(tiles(after, TODAY).quiet, 0);
});

test('My Team: totals, one quiet referral on another rep, one person with no referral yet', () => {
  const s = demoStory(TODAY);
  const team = teamView(s, TODAY);
  const quiet = team.people.filter((p) => p.quiet);
  const none = team.people.filter((p) => p.referrals === 0);
  assert.equal(none.length, 1);
  assert.equal(none[0].line, 'No referral yet');
  assert.ok(quiet.some((p) => p.name !== s.rep.name && /No update in \d+ days/.test(p.line)));
  assert.equal(team.totals.referrals, team.people.reduce((n, p) => n + p.referrals, 0));
  assert.equal(team.totals.quiet, quiet.length);
  // The rep's own quiet referral clears on My Team once the partner saves.
  const after = teamView(saveStatus(s, s.referrals[0].id, 'Reached the customer', TODAY).state, TODAY);
  assert.equal(after.people.find((p) => p.name === s.rep.name).quiet, false);
});

test('offered times are the next three weekday slots after today', () => {
  assert.deepEqual(offeredTimes('2026-12-04'), ['Mon Dec 7, 10 AM', 'Mon Dec 7, 2 PM', 'Tue Dec 8, 9 AM']);
  assert.deepEqual(offeredTimes(TODAY), ['Tue Dec 8, 10 AM', 'Tue Dec 8, 2 PM', 'Wed Dec 9, 9 AM']);
});

test('booking: a picked time adds the referral as Intro call booked with dated lines; Call books nothing', () => {
  const s = demoStory(TODAY);
  const send = s.newReferral;
  const text = bookIntro(s, { bestWay: 'Text', consent: true, pick: 0 }, TODAY);
  assert.equal(text.plan.invite, true);
  const r = text.state.referrals.at(-1);
  assert.equal(r.practice, send.practice);
  assert.equal(r.status, 'Intro call booked');
  assert.deepEqual(r.history.map((h) => h.text), [
    `Sent to ${send.partnerName}`,
    `Invite texted to ${send.contact}`,
    `${send.contactFirst} picked ${offeredTimes(TODAY)[0]}`,
  ]);
  const email = bookIntro(s, { bestWay: 'Email', consent: true, pick: 2 }, TODAY);
  assert.equal(email.state.referrals.at(-1).history[1].text, `Invite emailed to ${send.contact}`);
  const call = bookIntro(s, { bestWay: 'Call', consent: true, pick: 0 }, TODAY);
  assert.equal(call.plan.invite, false);
  assert.equal(call.state.referrals.at(-1).status, 'Sent to partner');
  assert.deepEqual(call.state.referrals.at(-1).history.map((h) => h.text), [`Sent to ${send.partnerName}`, `${send.partnerName} will call the office`]);
});

test('booking without consent sends nothing and adds nothing', () => {
  const s = demoStory(TODAY);
  const r = bookIntro(s, { bestWay: 'Text', consent: false, pick: 0 }, TODAY);
  assert.equal(r.plan.invite, false);
  assert.equal(r.plan.reason, 'no-consent');
  assert.equal(r.state, s);
});
