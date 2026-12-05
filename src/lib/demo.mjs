// The sealed /demo page (SPEC_SteveDemo r4): its switch, example story and the state changes
// the page makes in the browser. Example data only; nothing here reads or posts to a flow,
// the gateway or a list. Partner names come from the shared catalog and the intro invite
// from the shared booking rules (@hsbs/shared, LTI-SHARED-016), so the demo shows the same
// words the app will use.
import { planIntro } from '@hsbs/shared/intro-booking';
import { partner } from '@hsbs/shared/partners';

/** The partners the Field app sends to today. The demo shows no other. */
export const DEMO_PARTNER_KEYS = Object.freeze(['HealthFirst', 'Staffing']);
/** Days without a partner update before a referral is flagged. */
export const QUIET_DAYS = 7;
/** Statuses that close a referral, so it is never flagged quiet. */
const CLOSED = ['Signed (Closed won)', 'Not moving forward (Closed lost)'];

/**
 * On only when REP_APP_ENABLED and DEMO_ENABLED are both exactly "true", and never on
 * production: the demo lives on a preview link only.
 * @param {Record<string, string | undefined>} env
 */
export const demoEnabled = (env) =>
  env.REP_APP_ENABLED === 'true' && env.DEMO_ENABLED === 'true' && env.VERCEL_ENV !== 'production';

/** Today in Eastern time, yyyy-MM-dd. */
export const easternDay = (now = new Date()) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);

/** @param {string} iso */
const utc = (iso) => {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
};

/** @param {string} iso @param {number} n */
export const addDays = (iso, n) => {
  const d = utc(iso);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

/** "Dec 7". @param {string} iso */
export const showDay = (iso) => new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric' }).format(utc(iso));

/** "Tue Dec 8". @param {string} iso */
const showWeekday = (iso) =>
  new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric' }).format(utc(iso)).replace(',', '');

/** @param {string} key */
const nameOf = (key) => partner(key)?.name ?? '';

/**
 * @typedef {{ date: string, text: string }} HistoryLine
 * @typedef {{ id: string, practice: string, contact: string, partnerKey: string, status: string, lastUpdate: string, history: HistoryLine[] }} Referral
 * @typedef {{ name: string, role: string, referrals: number, quietPractice?: string, quietDays?: number }} Teammate
 * @typedef {{ rep: { name: string, role: string }, referrals: Referral[], team: Teammate[], newReferral: { practice: string, contact: string, contactFirst: string, partnerKey: string, partnerName: string } }} DemoState
 */

/**
 * The example story, dated from today so it always reads as current.
 * @param {string} today
 * @returns {DemoState}
 */
export function demoStory(today) {
  const day = (n) => addDays(today, -n);
  const hf = nameOf('HealthFirst');
  const dd = nameOf('Staffing');
  return {
    rep: { name: 'Jordan Ellis', role: 'AE' },
    referrals: [
      {
        id: 'r1',
        practice: 'Cedar Point Smiles',
        contact: 'Jamie Fox',
        partnerKey: 'HealthFirst',
        status: 'Sent to partner',
        lastUpdate: day(8),
        history: [
          { date: day(8), text: `Sent to ${hf}` },
          { date: day(8), text: `Intro email sent to ${hf}` },
        ],
      },
      {
        id: 'r2',
        practice: 'Maple Grove Family Dental',
        contact: 'Chris Lane',
        partnerKey: 'HealthFirst',
        status: 'Demo set',
        lastUpdate: day(2),
        history: [
          { date: day(16), text: `Sent to ${hf}` },
          { date: day(12), text: `${hf}: Reached the customer` },
          { date: day(2), text: `${hf}: Demo set` },
        ],
      },
      {
        id: 'r3',
        practice: 'Harbor View Dental',
        contact: 'Pat Moreno',
        partnerKey: 'Staffing',
        status: 'Reached the customer',
        lastUpdate: day(3),
        history: [
          { date: day(10), text: `Sent to ${dd}` },
          { date: day(3), text: `${dd}: Reached the customer` },
        ],
      },
      {
        id: 'r4',
        practice: 'Lakeside Orthodontics',
        contact: 'Dana Brooks',
        partnerKey: 'HealthFirst',
        status: 'Signed (Closed won)',
        lastUpdate: day(5),
        history: [
          { date: day(30), text: `Sent to ${hf}` },
          { date: day(24), text: `${hf}: Reached the customer` },
          { date: day(15), text: `${hf}: Demo set` },
          { date: day(5), text: `${hf}: Signed (Closed won)` },
        ],
      },
    ],
    team: [
      { name: 'Taylor Brooks', role: 'AE', referrals: 3, quietPractice: 'Summit Pediatric Dental', quietDays: 9 },
      { name: 'Morgan Reyes', role: 'FSC', referrals: 2 },
      { name: 'Drew Coleman', role: 'FSC', referrals: 0 },
    ],
    newReferral: { practice: 'Birchwood Family Dental', contact: 'Riley Chen', contactFirst: 'Riley', partnerKey: 'HealthFirst', partnerName: hf },
  };
}

/** Days since the partner last updated an open referral; 0 once it is closed. @param {Referral} r @param {string} today */
export const quietDays = (r, today) => (CLOSED.includes(r.status) ? 0 : Math.round((utc(today).getTime() - utc(r.lastUpdate).getTime()) / 86_400_000));

/** @param {Referral} r @param {string} today */
const isQuiet = (r, today) => quietDays(r, today) >= QUIET_DAYS;

/**
 * The partner saves a status. A Save that repeats the current status changes nothing, so
 * it adds no second history line.
 * @param {DemoState} state @param {string} id @param {string} status @param {string} today
 * @returns {{ state: DemoState, changed: boolean }}
 */
export function saveStatus(state, id, status, today) {
  const r = state.referrals.find((x) => x.id === id);
  if (!r || r.status === status) return { state, changed: false };
  const updated = { ...r, status, lastUpdate: today, history: [...r.history, { date: today, text: `${nameOf(r.partnerKey)}: ${status}` }] };
  return { state: { ...state, referrals: state.referrals.map((x) => (x.id === id ? updated : x)) }, changed: true };
}

/** @param {DemoState} state @param {string} today */
export function tiles(state, today) {
  const rs = state.referrals;
  return {
    sent: rs.length,
    open: rs.filter((r) => !CLOSED.includes(r.status)).length,
    signed: rs.filter((r) => r.status === 'Signed (Closed won)').length,
    quiet: rs.filter((r) => isQuiet(r, today)).length,
  };
}

/**
 * My Team for the RGM: the rep's own row from the live demo state, then the example team.
 * @param {DemoState} state @param {string} today
 */
export function teamView(state, today) {
  const ownQuiet = state.referrals.filter((r) => isQuiet(r, today));
  const own = {
    name: state.rep.name,
    role: state.rep.role,
    referrals: state.referrals.length,
    quiet: ownQuiet.length > 0,
    line: ownQuiet.length ? `${ownQuiet[0].practice}. No update in ${quietDays(ownQuiet[0], today)} days` : 'Every referral updated this week',
  };
  const others = state.team.map((t) => ({
    name: t.name,
    role: t.role,
    referrals: t.referrals,
    quiet: Boolean(t.quietPractice),
    line: t.referrals === 0 ? 'No referral yet' : t.quietPractice ? `${t.quietPractice}. No update in ${t.quietDays} days` : 'Every referral updated this week',
  }));
  const people = [own, ...others];
  return {
    people,
    totals: {
      referrals: people.reduce((n, p) => n + p.referrals, 0),
      quiet: people.filter((p) => p.quiet).length,
      none: people.filter((p) => p.referrals === 0).length,
    },
  };
}

/**
 * The next three weekday slots after today: 10 AM and 2 PM on the first, 9 AM on the next.
 * @param {string} today
 */
export function offeredTimes(today) {
  /** @type {string[]} */
  const days = [];
  for (let n = 1; days.length < 2; n += 1) {
    const d = addDays(today, n);
    const wd = utc(d).getUTCDay();
    if (wd !== 0 && wd !== 6) days.push(d);
  }
  return [`${showWeekday(days[0])}, 10 AM`, `${showWeekday(days[0])}, 2 PM`, `${showWeekday(days[1])}, 9 AM`];
}

/**
 * Planned: the rep sends the new referral and books the intro. The invite comes from the
 * shared rules (planIntro). With an invite, the customer's pick books the call. Call adds
 * the referral with no invite. No consent adds nothing.
 * @param {DemoState} state
 * @param {{ bestWay: 'Text' | 'Email' | 'Call', consent: boolean, pick: number }} choice
 * @param {string} today
 */
export function bookIntro(state, choice, today) {
  const n = state.newReferral;
  const times = offeredTimes(today);
  const plan = planIntro({ consent: choice.consent, bestWay: choice.bestWay, partnerKey: n.partnerKey, repName: state.rep.name, customerFirstName: n.contactFirst, times });
  if (plan.reason === 'no-consent' || plan.reason === 'not-ready') return { state, plan };
  const sent = { date: today, text: `Sent to ${n.partnerName}` };
  const history = plan.invite
    ? [sent, { date: today, text: `Invite ${plan.channel === 'Text' ? 'texted' : 'emailed'} to ${n.contact}` }, { date: today, text: `${n.contactFirst} picked ${times[choice.pick] ?? times[0]}` }]
    : [sent, { date: today, text: `${n.partnerName} will call the office` }];
  /** @type {Referral} */
  const r = { id: 'r-new', practice: n.practice, contact: n.contact, partnerKey: n.partnerKey, status: plan.invite ? 'Intro call booked' : 'Sent to partner', lastUpdate: today, history };
  return { state: { ...state, referrals: [...state.referrals.filter((x) => x.id !== 'r-new'), r] }, plan };
}
