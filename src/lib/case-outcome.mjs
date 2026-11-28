// One Field read-side classifier for a Service Case (Codex Field audit 11/28/2026, finding 2).
// Track's tiles, the lead screen and My Earnings all ask this module what a case is, so the
// three never disagree. It says what the case is. Whether the case earns money stays with the
// SPIFF Ledger and the Field eligibility rules; nothing here earns or voids an award.
//
// The words come from the signed status mapping, LTI-SHARED-011 r4 (E16, signed by Brian
// 11/27/2026 9:04 PM ET). Field keeps its own copy, since Field and the other product stay
// separate. A change to a word or a rung needs a new signed revision, then this table and
// `case-outcome.test.mjs` change together.
//
// Rules carried from the mapping and ladder v6:
// - One rung per case: sent, qualified, demo, quote, won, lost, with parked on the side.
// - Activity is not status. "No change this week" and "Trying to reach" never move a case up.
// - Qualified follows decision 146: reached, with no active Doesn't qualify marker
//   (Qualified No). A qualified case that is later lost still counts as qualified.
// - Closing outcomes are won, lost and parked only. Plain "Closed" is not an outcome: it is
//   unclassified and reads as still open until the partner names one of the three.
// - Complete is Closed Won. Hand back to HSBS is Parked; with no revisit date it is Closed
//   Lost. 1F sends no revisit date on a case, so a handed back case reads closed.

/** The rungs, lowest first. Parked sits beside them, never above or below. */
export const RUNGS = Object.freeze(['sent', 'qualified', 'demo', 'quote', 'won', 'lost']);

/**
 * Stored word (lower case, one space) to rung, from LTI-SHARED-011 r4 "Proposed mapping"
 * and the four ruled words. `null` is activity: the word names no rung. The few aliases
 * marked below are the Field app's own older spellings of a mapped word.
 * @type {Readonly<Record<string, 'sent' | 'qualified' | 'demo' | 'quote' | 'won' | 'lost' | 'parked' | null>>}
 */
export const MAPPED_WORDS = Object.freeze({
  // Delivery state: Sent.
  received: 'sent',
  introduced: 'sent',
  'introduced to solution company': 'sent',
  new: 'sent',
  sent: 'sent', // Field alias: the old Partner Status for a case sent to the partner
  'trying to reach': 'sent',
  'attempting contact': 'sent',
  // Activity: keeps the case's last rung.
  'no change this week': null,
  // Qualified.
  reached: 'qualified',
  connected: 'qualified',
  qualified: 'qualified',
  'reached the doctor': 'qualified', // Field alias: Reached as the partner page shows it
  yes: 'qualified', // Talked To Doctor "Yes"
  'talked with the doctor': 'qualified', // Field alias: the Talked To Doctor "Yes" label
  'talked with the customer': 'qualified', // Field alias: the staffing label
  // Demo/Presentation.
  'meeting set': 'demo',
  scheduled: 'demo',
  'demo/presentation': 'demo',
  'demo set': 'demo', // Field alias: the partner page label for Meeting set
  'meeting held': 'demo', // Field alias: a held meeting is still the demo rung
  // Quote & Order.
  'proposal or agreement sent': 'quote',
  'proposal sent': 'quote',
  proposal: 'quote', // Field alias
  'quote review': 'quote',
  'order & implementation': 'quote',
  // Closed Won.
  signed: 'won',
  'close won': 'won',
  won: 'won',
  'closed - won': 'won',
  'closed won': 'won',
  complete: 'won', // ruled 11/27: Complete is Closed Won
  // Closed Lost.
  'not moving forward': 'lost',
  'close loss': 'lost',
  'closed - lost': 'lost',
  lost: 'lost',
  'not a fit': 'lost',
  'closed lost': 'lost',
  'closed no sale': 'lost', // ruled 11/27
  'already a customer': 'lost', // Field alias: an older close word (spec v3 test 17), not a sale
  // Parked, ruled 11/27.
  'hand back to hsbs': 'parked',
  'returned to hsbs': 'parked',
  'handed back': 'parked',
  'handed back to hsbs': 'parked',
  held: 'parked', // Field alias: the old stored hand-back Partner Status
});

/**
 * A stored word as the table keys it: trimmed, one space, lower case, no closing period, and
 * no meeting or sign date after it ("Meeting set for Nov 20, 2026" is "meeting set").
 * @param {unknown} raw
 */
export function normalWord(raw) {
  const text = typeof raw === 'string' ? raw : '';
  return text
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()
    .replace(/[.\s]+$/, '')
    .replace(/ (?:for|on) [a-z]{3} \d{1,2}, \d{4}$/, '');
}

/**
 * The rung a stored word names. '' for no word, an activity word, plain "Closed", or a word
 * the signed mapping does not hold (unclassified).
 * @param {unknown} raw
 * @returns {'' | 'sent' | 'qualified' | 'demo' | 'quote' | 'won' | 'lost' | 'parked'}
 */
export function rungOf(raw) {
  const word = normalWord(raw);
  if (!word) return '';
  // "Not yet, still trying" and "Not yet, haven't tried" are Talked To Doctor "Not yet".
  if (/^not yet\b/.test(word) || word === 'not called yet') return 'sent';
  const rung = Object.hasOwn(MAPPED_WORDS, word) ? MAPPED_WORDS[word] : '';
  return rung ?? '';
}

/**
 * A word the classifier cannot place: not blank, not activity, not in the signed mapping.
 * Plain "Closed" is one. These read as open and belong on the exceptions list.
 * @param {unknown} raw
 */
export function isUnclassifiedWord(raw) {
  const word = normalWord(raw);
  if (!word) return false;
  return rungOf(raw) === '' && !(Object.hasOwn(MAPPED_WORDS, word) && MAPPED_WORDS[word] === null);
}

const RANK = { sent: 1, qualified: 2, demo: 3, quote: 4, won: 5 };

/**
 * What one case line is. `line` is a sanitized Track line (track.mjs sanitizeLine) or a raw
 * 1F case: its Partner Status is `status`, else `partnerStatus`.
 * @param {{ status?: unknown, partnerStatus?: unknown, qualified?: unknown, closedReason?: unknown } | null | undefined} line
 * @returns {{
 *   rung: '' | 'sent' | 'qualified' | 'demo' | 'quote' | 'won' | 'lost' | 'parked',
 *   outcome: '' | 'won' | 'lost' | 'parked',
 *   closed: boolean,
 *   reached: boolean,
 *   qualified: boolean,
 *   notQualifiedMark: boolean,
 *   notQualifiedClose: boolean,
 *   unclassified: boolean,
 * }}
 */
export function caseOutcome(line) {
  const l = line && typeof line === 'object' ? line : {};
  const status = typeof l.status === 'string' && l.status.trim() ? l.status : typeof l.partnerStatus === 'string' ? l.partnerStatus : '';
  const stored = typeof l.qualified === 'string' ? l.qualified.trim() : '';
  const closedReason = typeof l.closedReason === 'string' ? l.closedReason.trim() : '';
  // A Doesn't qualify marker: Qualified No as stored.
  const notQualifiedMark = stored === 'No';
  // Closed as not qualified: Qualified No and Closed Reason Not qualified, both stored (spec
  // section 5). Qualified No alone never closes a case: that is incomplete evidence.
  const notQualifiedClose = notQualifiedMark && closedReason === 'Not qualified';
  let rung = rungOf(status);
  // Qualified "Yes" on the case is the Qualified rung (signed mapping), so a case with no
  // stage past first contact still reads qualified when the partner stored Yes.
  if (stored === 'Yes' && (rung === '' || rung === 'sent') && !isUnclassifiedWord(status)) rung = 'qualified';
  if (notQualifiedClose && rung !== 'won') rung = 'lost';
  const outcome = rung === 'won' || rung === 'lost' || rung === 'parked' ? rung : '';
  // The partner reached the customer: a stage at or past Qualified, or Qualified Yes stored.
  // A lost or parked case was reached only when Qualified Yes says so.
  const reached = (RANK[rung] ?? 0) >= RANK.qualified || stored === 'Yes';
  return {
    rung,
    outcome,
    // Parked with no revisit date is Closed Lost (ladder v6). 1F sends none, so it closes.
    closed: outcome !== '',
    reached,
    // Decision 146: reached, with no active Doesn't qualify marker.
    qualified: reached && !notQualifiedMark,
    notQualifiedMark,
    notQualifiedClose,
    unclassified: isUnclassifiedWord(status),
  };
}

/**
 * Where a referral stands on Track: 'signed' when any case is won (or 1F's `signed` flag),
 * 'closed' when every case is closed (or 1F's `closed` flag), else 'inProgress'. A referral
 * with no case yet is in progress.
 * @param {{ signed?: boolean, closed?: boolean, lines?: unknown[] }} row
 * @returns {'signed' | 'closed' | 'inProgress'}
 */
export function referralOutcome(row) {
  const lines = Array.isArray(row?.lines) ? row.lines : [];
  const outcomes = lines.map((line) => caseOutcome(/** @type {any} */ (line)));
  if (row?.signed === true || outcomes.some((o) => o.outcome === 'won')) return 'signed';
  if (row?.closed === true || (outcomes.length > 0 && outcomes.every((o) => o.closed))) return 'closed';
  return 'inProgress';
}
