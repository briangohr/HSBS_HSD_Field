// The sealed /demo page's sample people (SPEC_SteveDemo r4, rebuilt 12/5/2026 on the real
// app screens). Sample data in the exact shapes HSBS 1F answers with (`list`, `earnings`,
// `team`; docs/field-flow-contract.md), so the demo runs it through the same code the live
// routes use and every screen, count and dollar is the app's own. People, practices and
// amounts follow the locked design sheets HSBS-APP-03 (Jordan Ellis, FSC) and HSBS-APP-04
// (Morgan Reyes, RGM); dollars are samples. Dates count back from today (Eastern), so the
// story always reads as current. Pure: no flow, list, gateway or network.

/** The Solutions value a staffing case carries (rep-companies.mjs). */
export const STAFFING = 'HS Staffing / Recruiting Services (including GoTu)';

/** The quiet HealthFirst referral the partner updates in the demo. */
export const QUIET_ID = '9001';
/** The referral Jordan sends in the demo, and the one Morgan sends. */
export const FIELD_NEW_ID = '9101';
export const RGM_NEW_ID = '9201';

/**
 * Stand-ins for what the person types on Send. The answers are built once with these, and
 * the page puts the typed words in their place, so a new referral shows under its own name.
 */
export const TOKENS = Object.freeze({
  field: { practice: 'Qzfpracticezq', contact: 'Qzfcontactzq' },
  rgm: { practice: 'Qzrpracticezq', contact: 'Qzrcontactzq' },
});

/**
 * Sample values the Send forms open with, so a walk needs no typing. Fictional people, 555
 * phone numbers and made-up JDE numbers. The office's OK is left for the person to tick.
 */
export const DEMO_SAMPLE = Object.freeze({
  field: {
    healthFirst: {
      contactName: 'Riley Chen',
      practiceName: 'Birchwood Family Dental',
      practiceState: 'PA',
      jde: '448311',
      officePhone: '555-010-0190',
      preferredContact: 'Text',
      notes: 'Office manager asked about emergency kits and infection control testing.',
    },
    staffing: {
      contactName: 'Riley Chen',
      practiceName: 'Birchwood Family Dental',
      jde: '448311',
      officePhone: '555-010-0190',
      preferredContact: 'Text',
      practiceType: 'Private practice',
      notes: 'Needs a hygienist two days a week.',
    },
  },
  rgm: {
    healthFirst: {
      contactName: 'Jesse Park',
      practiceName: 'Willow Creek Dental',
      practiceState: 'NJ',
      jde: '448402',
      officePhone: '555-010-0175',
      preferredContact: 'Call',
      notes: '',
    },
    staffing: {
      contactName: 'Jesse Park',
      practiceName: 'Willow Creek Dental',
      jde: '448402',
      officePhone: '555-010-0175',
      preferredContact: 'Call',
      practiceType: 'Group',
      notes: '',
    },
  },
});

/** What HealthFirst can save on the quiet referral in the demo: nothing yet, or one of two. */
export const PARTNER_STATES = Object.freeze(['', 'Reached', 'Trying to reach']);
/** A new referral: none, HealthFirst, or Direct Dental for a private practice or a group. */
export const NEW_KINDS = Object.freeze(['none', 'hf', 'private', 'group']);

/** The new referral's kind from what was sent. @param {{ company?: string, practiceType?: string } | null | undefined} sent */
export function newKind(sent) {
  if (!sent) return 'none';
  if (sent.company === 'Staffing') return sent.practiceType === 'Group' ? 'group' : 'private';
  return 'hf';
}

/** @param {string} iso @param {number} n */
export function addDays(iso, n) {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

/** "Nov 10, 2026", the way the partner page writes a meeting date. @param {string} iso */
const longDay = (iso) => {
  const [y, m, d] = iso.split('-').map(Number);
  return new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric', year: 'numeric' }).format(new Date(Date.UTC(y, m - 1, d)));
};

const hfCase = (status, updated, extra = {}) => ({ company: 'HealthFirst', partnerStatus: status, updated, ...extra });
const ddCase = (status, updated, practiceType, extra = {}) => ({ company: STAFFING, partnerStatus: status, updated, practiceType, ...extra });
const said = (on, text) => ({ on, text });
const rep = (referralId, practiceName, amount, earnedOn, o = {}) => ({
  referralId,
  practiceName,
  event: 'Reached',
  payeeRole: 'Rep',
  amount,
  earnedOn,
  status: 'Waiting',
  paidOn: '',
  voidReason: '',
  disputed: false,
  company: 'HealthFirst',
  ...o,
});

/**
 * The new referral as 1F lists it right after the send: its case names the company and has
 * no partner status yet.
 * @param {string} id @param {'field' | 'rgm'} who @param {string} kind @param {string} today
 */
function sentNow(id, who, kind, today) {
  const t = TOKENS[who];
  const line = kind === 'hf' ? hfCase('', '') : ddCase('', '', kind === 'group' ? 'Group' : 'Private practice');
  return { id, doctor: t.contact, practice: t.practice, created: today, cases: [line], history: [], reached: false };
}

/**
 * Jordan Ellis's referrals and Rep ledger rows (HSBS-APP-03): four referrals, $400 earned,
 * $100 paid. `partner` is what HealthFirst saved on the quiet referral; `kind` the referral
 * Jordan sent in the demo.
 * @param {string} today @param {string} [partner] @param {string} [kind]
 */
export function jordan(today, partner = '', kind = 'none') {
  const day = (n) => addDays(today, -n);
  const quiet = { id: QUIET_ID, doctor: 'Jamie Fox', practice: 'Cedar Point Smiles', created: day(8), cases: [hfCase('', '')], history: [], reached: false };
  if (partner === 'Reached') {
    Object.assign(quiet, {
      cases: [hfCase('Reached', today, { qualified: 'Yes', talkedToDoctor: 'Yes' })],
      history: [said(today, 'HealthFirst: Reached the customer')],
      reached: true,
    });
  } else if (partner === 'Trying to reach') {
    Object.assign(quiet, {
      cases: [hfCase('Trying to reach', today, { talkedToDoctor: 'Not yet, still trying' })],
      history: [said(today, 'HealthFirst: Trying to reach')],
    });
  }
  const referrals = [
    quiet,
    {
      id: '9002',
      doctor: 'Pat Moreno',
      practice: 'Riverside Family Dentistry',
      created: day(25),
      cases: [hfCase('Proposal or agreement sent', day(4), { qualified: 'Yes', talkedToDoctor: 'Yes' })],
      history: [said(day(23), 'HealthFirst: Reached the customer'), said(day(4), 'HealthFirst: Proposal or agreement sent')],
      reached: true,
    },
    {
      id: '9003',
      doctor: 'Chris Morgan',
      practice: 'Lakeview Dental Group',
      created: day(29),
      cases: [ddCase('Meeting set', day(6), 'Group', { qualified: 'Yes', talkedToDoctor: 'Yes' })],
      history: [said(day(26), 'Direct Dental: Reached the customer'), said(day(6), `Direct Dental: Meeting set for ${longDay(day(-4))}`)],
      reached: true,
    },
    {
      id: '9004',
      doctor: 'Dana Wells',
      practice: 'Maple Grove Dental',
      created: day(32),
      cases: [hfCase('Signed', day(19), { qualified: 'Yes', talkedToDoctor: 'Yes' })],
      history: [
        said(day(30), 'HealthFirst: Reached the customer'),
        said(day(30), `HealthFirst: Meeting set for ${longDay(day(25))}`),
        said(day(19), 'HealthFirst: Signed (Closed won)'),
      ],
      reached: true,
      signed: true,
    },
  ];
  const rows = [
    rep('9002', 'Riverside Family Dentistry', 100, day(23)),
    rep('9003', 'Lakeview Dental Group', 200, day(26), { company: 'Staffing', practiceType: 'Group' }),
    rep('9004', 'Maple Grove Dental', 100, day(30), { status: 'Paid', paidOn: day(21) }),
  ];
  // HealthFirst reached and qualified the quiet office: HSBS 10 writes the $100 award.
  if (partner === 'Reached') rows.push(rep(QUIET_ID, 'Cedar Point Smiles', 100, today));
  if (kind !== 'none') referrals.unshift(sentNow(FIELD_NEW_ID, 'field', kind, today));
  return { referrals, rows };
}

/**
 * Morgan Reyes's own referrals and Rep ledger rows (HSBS-APP-04 screens 2 and 6): one
 * referral, $100 earned, nothing paid yet. `kind` is the referral Morgan sent in the demo.
 * @param {string} today @param {string} [kind]
 */
export function morgan(today, kind = 'none') {
  const day = (n) => addDays(today, -n);
  const referrals = [
    {
      id: '9200',
      doctor: 'Alex Kim',
      practice: 'Brookside Dental Care',
      created: day(12),
      cases: [hfCase('Meeting set', day(3), { qualified: 'Yes', talkedToDoctor: 'Yes' })],
      history: [said(day(10), 'HealthFirst: Reached the customer'), said(day(3), `HealthFirst: Meeting set for ${longDay(day(-3))}`)],
      reached: true,
    },
  ];
  const rows = [rep('9200', 'Brookside Dental Care', 100, day(10))];
  if (kind !== 'none') referrals.unshift(sentNow(RGM_NEW_ID, 'rgm', kind, today));
  return { referrals, rows };
}

/**
 * Morgan's team as 1F `team` answers it (HSBS-APP-04 screen 3): Jordan (live from the demo
 * state), Taylor Brooks with two signed offices, Casey Nguyen with one open referral, Drew
 * Coleman with none yet, and two people not signed up. Morgan's own Manager rows: $50 on
 * each of the three signed offices, $50 paid.
 * @param {string} today @param {string} [partner] @param {string} [kind]
 */
export function team(today, partner = '', kind = 'none') {
  const day = (n) => addDays(today, -n);
  const j = jordan(today, partner, kind);
  const taylor = {
    referrals: [
      {
        id: '9301',
        doctor: 'Robin Shah',
        practice: 'Harbor Dental Studio',
        created: day(27),
        cases: [ddCase('Signed', day(18), 'Private practice', { qualified: 'Yes', talkedToDoctor: 'Yes' })],
        history: [said(day(25), 'Direct Dental: Reached the customer'), said(day(18), 'Direct Dental: Signed (Closed won)')],
        reached: true,
        signed: true,
      },
      {
        id: '9302',
        doctor: 'Lee Carter',
        practice: 'Summit Pediatric Dental',
        created: day(31),
        cases: [hfCase('Signed', day(15), { qualified: 'Yes', talkedToDoctor: 'Yes' })],
        history: [said(day(29), 'HealthFirst: Reached the customer'), said(day(15), 'HealthFirst: Signed (Closed won)')],
        reached: true,
        signed: true,
      },
    ],
    rows: [
      rep('9301', 'Harbor Dental Studio', 100, day(25), { company: 'Staffing', practiceType: 'Private practice', status: 'Paid', paidOn: day(21) }),
      rep('9302', 'Summit Pediatric Dental', 100, day(29)),
    ],
  };
  const casey = {
    referrals: [
      {
        id: '9401',
        doctor: 'Sam Rivera',
        practice: 'Oak Hill Dental',
        created: day(19),
        cases: [hfCase('Trying to reach', day(4), { talkedToDoctor: 'Not yet, still trying' })],
        history: [said(day(4), 'HealthFirst: Trying to reach')],
        reached: false,
      },
    ],
    rows: [],
  };
  const mgr = (referralId, practiceName, earnedOn, repEmail, o = {}) => ({
    referralId,
    practiceName,
    event: 'Signed',
    payeeRole: 'Manager',
    amount: 50,
    earnedOn,
    status: 'Waiting',
    paidOn: '',
    voidReason: '',
    disputed: false,
    company: 'HealthFirst',
    repEmail,
    ...o,
  });
  return {
    team: [
      { signedUp: true, name: 'Jordan Ellis', email: 'jordan.ellis@sample.invalid', role: 'FSC', registeredOn: day(33), ...j },
      { signedUp: true, name: 'Taylor Brooks', email: 'taylor.brooks@sample.invalid', role: 'AE', registeredOn: day(31), ...taylor },
      { signedUp: true, name: 'Casey Nguyen', email: 'casey.nguyen@sample.invalid', role: 'FSC', registeredOn: day(26), ...casey },
      { signedUp: true, name: 'Drew Coleman', email: 'drew.coleman@sample.invalid', role: 'FSC', registeredOn: day(38), referrals: [], rows: [] },
      { signedUp: false, name: 'Avery Quinn' },
      { signedUp: false, name: 'Sam Ortiz' },
    ],
    managerRows: [
      mgr('9004', 'Maple Grove Dental', day(19), 'jordan.ellis@sample.invalid', { status: 'Paid', paidOn: day(14) }),
      mgr('9301', 'Harbor Dental Studio', day(18), 'taylor.brooks@sample.invalid', { company: 'Staffing', practiceType: 'Private practice' }),
      mgr('9302', 'Summit Pediatric Dental', day(15), 'taylor.brooks@sample.invalid'),
    ],
  };
}
