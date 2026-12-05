// The sealed /demo page (SPEC_SteveDemo r4, rebuilt 12/5/2026 on the real app screens): its
// switch, its dates and the words of the Planned intro call booking. The booking is not in
// the app yet; its invite comes from the shared rules (@hsbs/shared/intro-booking,
// LTI-SHARED-016) and partner names from the shared catalog, so the demo shows the words the
// app will use. Pure: nothing here reads or posts to a flow, the gateway or a list.
import { planIntro } from '@hsbs/shared/intro-booking';
import { partner } from '@hsbs/shared/partners';

/**
 * On only when REP_APP_ENABLED and DEMO_ENABLED are both exactly "true", and never on
 * production: the demo lives on a preview link only.
 * @param {Record<string, string | undefined>} env
 */
export const demoEnabled = (env) =>
  env.REP_APP_ENABLED === 'true' && env.DEMO_ENABLED === 'true' && env.VERCEL_ENV !== 'production';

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

/** The contact's first name, for the invite. @param {unknown} contact */
export const firstName = (contact) => String(contact ?? '').trim().split(/\s+/)[0] ?? '';

/**
 * @typedef {{ company: string, practiceType?: string, practice: string, contact: string, bestWay: string, consent: boolean }} Sent
 */

/**
 * Planned: the intro call invite for a referral just sent, from the shared rules.
 * @param {Sent} sent @param {string} repName @param {string} today
 */
export const introFor = (sent, repName, today) =>
  planIntro({
    consent: sent.consent,
    bestWay: sent.bestWay,
    partnerKey: sent.company,
    repName,
    customerFirstName: firstName(sent.contact),
    times: offeredTimes(today),
  });

/**
 * The words of the Planned booking box on the Send form, as the rep fills it in.
 * @param {{ company: string, contact: string, bestWay: string, consent: boolean }} form
 * @param {string} repName @param {string} today
 * @returns {{ line: string, times: string[] }}
 */
export function bookingBox(form, repName, today) {
  const name = partner(form.company)?.name ?? 'The partner';
  if (!form.consent) return { line: `With the office's OK, ${name} offers three times for a short intro call.`, times: [] };
  if (!['Call', 'Text', 'Email'].includes(form.bestWay)) return { line: `Pick how to reach them. Text or Email sends three times to pick from.`, times: [] };
  const plan = introFor({ ...form, practice: '' }, repName, today);
  if (plan.invite) {
    const who = firstName(form.contact) || 'the contact';
    return { line: `${name} ${plan.channel === 'Text' ? 'texts' : 'emails'} ${who} three times to pick from:`, times: plan.times };
  }
  if (plan.reason === 'call') return { line: plan.line, times: [] };
  return { line: plan.reason === 'not-ready' ? plan.error : '', times: [] };
}

/**
 * The Planned words after a send: one line on the receipt, a tag on the Track row and the
 * dated steps on the lead screen. Empty when no invite went out (Call, or no OK).
 * @param {Sent} sent @param {string} repName @param {string} today @param {number} pick the customer's pick, -1 for none yet
 */
export function bookingAfter(sent, repName, today, pick = -1) {
  const plan = introFor(sent, repName, today);
  if (!plan.invite) return { receipt: '', tag: '', steps: /** @type {string[]} */ ([]) };
  const name = partner(sent.company)?.name ?? 'The partner';
  const first = firstName(sent.contact);
  const verb = plan.channel === 'Text' ? 'texted' : 'emailed';
  const picked = pick >= 0 && pick < plan.times.length ? plan.times[pick] : '';
  const steps = [`Invite ${verb} to ${sent.contact}`];
  if (picked) steps.push(`${first} picked ${picked}. Intro call booked`);
  return {
    receipt: `${name} ${plan.channel === 'Text' ? 'texts' : 'emails'} ${first} three times to pick from.`,
    tag: picked ? `Intro call booked: ${picked}` : `Invite ${verb}, waiting for ${first}`,
    steps,
  };
}
