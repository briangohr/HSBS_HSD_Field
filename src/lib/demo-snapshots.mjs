// The answers the /demo phones get, built on the server from the sample data
// (demo-data.mjs) with the same code the live routes run: /api/referral-list with feed and
// earnings on, /api/earnings and /api/team. Every count, word and dollar on the demo is the
// app's own. One answer per demo state, made once per page load and held in the page, so
// the page needs no network after it loads.
//
// Server only. rep-reads.mjs and rep-team.mjs reach field-flow.mjs for its limits and error
// classes; nothing here calls a flow (the browser test runs the demo with fake flow URLs
// and counts zero posts).
import { decorateReferrals } from './track.mjs';
import { leadViews } from './rep-lead.mjs';
import { repFeed } from './rep-track.mjs';
import { moneyView } from './rep-reads.mjs';
import { shapeTeam } from './rep-team.mjs';
import { parsePayPlan, parseStaffingPayPlan, payTerms } from './rep-pay-plan.mjs';
import { NEW_KINDS, PARTNER_STATES, jordan, morgan, team } from './demo-data.mjs';

/** The pay shown on the design sheets: HealthFirst $100 when reached and qualified, Direct
 * Dental $100 private and $200 group, $50 to the RGM on a sign. Sample amounts. */
export const DEMO_PAY_PLAN = 'reached:100,manager:50';
export const DEMO_STAFFING_PLAN = 'reached_private:100,reached_group:200,manager:50';

export const demoPlans = () => ({
  plan: /** @type {import('./rep-pay-plan.mjs').PayPlan} */ (parsePayPlan(DEMO_PAY_PLAN)),
  staffing: /** @type {import('./rep-pay-plan.mjs').StaffingPayPlan} */ (parseStaffingPayPlan(DEMO_STAFFING_PLAN)),
});

/** The key of one demo state's answer. @param {string} partner @param {string} kind */
export const stateKey = (partner, kind) => `${partner || 'none'}|${kind}`;

/**
 * What /api/referral-list answers with feed and earnings on (src/pages/api/referral-list.ts).
 * Its `money` is also the /api/earnings answer.
 * @param {{ referrals: unknown[], rows: unknown[] }} data @param {string} today
 */
export function listAnswer(data, today) {
  const { plan, staffing } = demoPlans();
  const { referrals, rows } = data;
  return {
    ...decorateReferrals(referrals, today),
    feed: repFeed(referrals, today),
    leads: leadViews(referrals, today),
    money: moneyView(referrals, rows, plan, staffing),
    terms: payTerms(true, plan, staffing),
  };
}

/** What /api/team answers with pay on (src/pages/api/team.ts). @param {unknown} raw @param {string} today */
export function teamAnswer(raw, today) {
  const { plan, staffing } = demoPlans();
  return { ...shapeTeam(raw, plan, today, { pay: true, staffing }), terms: payTerms(true, plan, staffing) };
}

/**
 * Every answer one phone can need. Field (Jordan): Track and Earnings for each partner save
 * and each new referral. RGM (Morgan): Morgan's own Track and Earnings for each new
 * referral, and My Team for each of Jordan's states.
 * @param {'field' | 'rgm'} view @param {string} today
 */
export function demoAnswers(view, today) {
  /** @type {Record<string, unknown>} */
  const lists = {};
  /** @type {Record<string, unknown>} */
  const teams = {};
  if (view === 'field') {
    for (const p of PARTNER_STATES) for (const k of NEW_KINDS) lists[stateKey(p, k)] = listAnswer(jordan(today, p, k), today);
  } else {
    for (const k of NEW_KINDS) lists[k] = listAnswer(morgan(today, k), today);
    for (const p of PARTNER_STATES) for (const k of NEW_KINDS) teams[stateKey(p, k)] = teamAnswer(team(today, p, k), today);
  }
  return { today, lists, teams };
}
