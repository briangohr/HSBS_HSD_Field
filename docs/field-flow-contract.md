# Field app: what the site sends and expects

The site side of the contract between this site and its three Power Automate flows. The
flow side (how 1F, 1J and 7F are built, step by step) lives in the build sheets in `docs/build/`
and on the Field Build Desk. When the two disagree, this doc wins and the sheet is fixed to
match. Ask Brian only when the gap changes what a real partner or rep receives or is paid.

Rules for all three flows: one HTTP trigger per flow, method POST, JSON in and JSON out. The
trigger URLs are secrets in Vercel env and never reach the browser, a log or this repo.
The site follows no redirect (`redirect: manual`) and treats any 3xx as a failed call.
A loopback `http://127.0.0.1` or `http://localhost` URL is allowed only so local tests
can stand in for a flow.

## The switch

`REP_APP_ENABLED` must be exactly `true`. Unset or any other value: every page and API
route answers 404 and no flow is called.

## Environment

| Name | What | Secret |
|---|---|---|
| `REP_APP_ENABLED` | The switch above | No |
| `FIELD_FLOW_URL` | HSBS 1F trigger URL, `https` only | Yes |
| `REGISTER_FLOW_URL` | HSBS 1J trigger URL, `https` only | Yes |
| `PARTNER_PAGE_ENABLED` | `/update/<key>` and `/api/partner-save`, exactly `true` (and `REP_APP_ENABLED`). Off: 404 and no 7F call | No |
| `PARTNER_FLOW_URL` | HSBS 7F Field partner (new site) trigger URL, `https` only | Yes |
| `GATEWAY_ENABLED` | Code that reads, writes or sends through HSBS GW (below), exactly `true` (and `REP_APP_ENABLED`). Off: nothing is posted to the gateway | No |
| `GATEWAY_FLOW_URL` | HSBS GW Field gateway (new site) trigger URL, `https` only | Yes |
| `GATEWAY_SECRET` | Sent as header `X-GW-Secret`. The flow refuses a call without it. At least 16 characters | Yes |
| `INTRO_CODE_ENABLED` | The intro job `POST /api/jobs/intro` (below), exactly `true` (and `REP_APP_ENABLED` and `GATEWAY_ENABLED`). Off: 404, nothing read, written or sent | No |
| `INTRO_CODE_DRY_RUN` | Exactly `true`: the intro job reads and plans but writes and sends nothing | No |
| `INTRO_SCOPE` | Exactly `live`: the intro job works real referrals. Anything else, or unset: TEST only, behind the TEST fence (intro job, below). Set `live` only on Brian's go | No |
| `JOB_SECRET` | Sent by a timer flow as header `X-Job-Secret`. At least 16 characters. A wrong or missing one is 401 | Yes |
| `PARTNER_OFFICE_CHECK` | The partner page asks the office count on a Direct Dental Group lead (7F, below), exactly `true` (and `PARTNER_PAGE_ENABLED`). Off: no question, and `/api/partner-save` sends every `offices` blank, so no lead earns the group amount | No |
| `PARTNER_DEAL_VALUE_ENABLED` | The partner page asks an optional Year 1 deal value on Demo set, Proposal and Signed, and the 7F save sends `dealValue` (7F, below), exactly `true` (and `PARTNER_PAGE_ENABLED`). Off: no field, `readLead` drops `dealValue`, and the save body has no `dealValue` key, exactly as before | No |
| `PARTNER_PARKED_ENABLED` | The partner page offers "Set aside for later (Parked)" with a revisit date, a reason and the saver's name, and "Pick it back up" on a parked lead; the 7F save sends `parkDate`, `parkReason` and `parkedBy` (7F, below), exactly `true` (and `PARTNER_PAGE_ENABLED`). Off: no choice, no field, `readLead` drops `parkedUntil`, `parked` and `unpark` are 422 `bad_value` field `choice`, and the save body has none of the three keys, exactly as before | No |
| `REP_APP_COMPANIES` | Which companies Send offers: `HealthFirst`, `Staffing`, comma separated. Unset is HealthFirst only | No |
| `REP_PAY_ENABLED` | Dollar amounts on screens, exactly `true`. Off until Brian approves pay | No |
| `REP_PAY_PLAN` | HealthFirst pay plan words (`src/lib/rep-pay-plan.mjs`). Set to `reached:100,manager:50` (promo file) | No |
| `REP_PAY_PLAN_STAFFING` | Staffing pay plan words. Set 11/22/2026 to `reached_private:100,reached_group:200,manager:50` ($100, or $200 when the rep picked `Group`, pay sheet R5 and R11), production and preview | No |
| `REP_ASK_STATE` | The HealthFirst form asks for the practice's state and sends `practiceState`, exactly `true`. Off: no State field and no `practiceState` in the body | No |
| `REP_CONFIRM_ENABLED` | `/confirm/<token>`, exactly `true`. Off: 404 and no confirm call to 1J. Not used at launch. On: the 1J confirm actions below | No |
| `FLOW_CACHE_SECONDS` | Track and Earnings cache in seconds, default 45. 0 turns it off. Over 300 is read as 300; unset, empty, negative or not a number is 45. Unlike the other names, read with exact case only | No |
| `REGISTER_IP_LIMIT` | Sign-ups per IP per 10 minutes, per server instance, default 200 | No |
| `JOIN_RGMS` | The RGM pick list for `/join` (roster match, below), a JSON list of `{"region","name","email"}` built from the field roster. Unset, empty, any bad entry, more than 100 entries or the same region twice: the free-text form. One bad entry turns the whole list off | No, but it holds staff emails, so it lives only in Vercel env |

## HSBS 1J: register (`/join`)

Request (built only from a validated form, `registerPayload` in
`src/lib/register-form.mjs`):

```json
{
  "action": "register",
  "firstName": "Test",
  "lastName": "Rep",
  "email": "test.rep@henryschein.com",
  "mobile": "303-555-0100",
  "role": "AE",
  "managerName": "Test Manager",
  "managerEmail": "test.manager@henryschein.com",
  "branch": "TEST Branch",
  "source": "QR"
}
```

- `role` is one of `AE`, `FSC`, `RM`, `ES`, `EST`, `HSFS`, `Other`.
  Thrive Signature is a program, not a role (Brian, 11/17); it stays only as a `source`.
  The page shows `RM` as RGM and sends `RM`.
- In the free-text form, AE (decision 113), HSFS and Other may leave both manager
  fields blank. If either is filled, both are checked. With `JOIN_RGMS` set, see
  roster match below.
- `source` is `QR`, `AE link`, `Thrive Signature link` or `Other`, from `?src=` on `/join`.

### Roster match (`JOIN_RGMS` set)

Brian, 11/17: free-text manager and region boxes get filled in every possible way, so
people are matched to the field roster instead. With `JOIN_RGMS` set, `/join` asks for
first and last name, Henry Schein email, mobile, role and the person's RGM, picked from a
list. There are no manager name, manager email or branch boxes.

- The list shows each RGM as `Name (REGION)` and posts only the region code. The RGM's
  email never reaches the page.
- The body keeps its shape. `managerName` and `managerEmail` are the picked RGM's name
  and email as `JOIN_RGMS` spells them, and `branch` is the region code (for example `OR`).
- "Not listed, or I don't know" sends `managerName`, `managerEmail` and `branch` as `""`,
  for any role. HSFS and Other may also leave the pick empty for the same result.
  AE, FSC, RM, ES and EST must pick an RGM or choose "Not listed, or I don't know."
- Any pick must be on the list and cannot match the person's own email. An invalid
  pick returns 422.

What 1J does with it (Brian's live edit, written out on the Field Build Desk):

1. Both manager fields blank is allowed for every role. One blank and one filled is still
   refused.
2. Match to the Rep Roster by `email` first, then by `mobile` (`NNN-NNN-NNNN`, exact). A
   match resends that row's link **to the row's own Rep Email**, never to the typed one, and
   changes nothing on the row. So someone who types a colleague's mobile only sends the
   colleague their own link, under the Link Resends limit.
3. No match: a new Pending row as today, with the picked RGM as the manager hint.

The Team Roster still alone decides managers and pay (D18). The pick is a hint, as the
typed manager was.

Before any 1J call the site has two limits of its own, per server instance, over 10
minutes: `REGISTER_IP_LIMIT` sign-ups per IP, and 5 sends per email from one IP. Either
one answers 429 "Too many tries. Please wait a few minutes." and calls nothing. Only a
send 1J may have acted on counts toward the email limit: a missing flow URL, a refused
connection, a 4xx refusal, a 429 or a 5xx other than 504 gives its count back.

Answers the site reads:

| Answer | Site does |
|---|---|
| 200 `{"ok":true}` | Shows "Check your Henry Schein email." The same words for a new email, a repeat and one over 1J's Link Resends limit |
| 200 with any other body, or non-JSON | 502 "Sign-up is not available right now." The person may try again |
| 4xx other than 408 and 429 | 422, refused fields: "Check your Henry Schein email, then try again." (roster match) or "Check your Henry Schein email and your manager's, then try again." (free-text form) |
| 3xx, 408, 429, 5xx, dropped connection | 502 "Sign-up is not available right now." |
| No answer in 45 s | 504 "This may have gone through. Check your email in a few minutes before you try again." |
| `REGISTER_FLOW_URL` not set | 503 "Sign-up is not available right now." Nothing reached 1J |

### confirm-peek and confirm (`/confirm/<token>`, off)

Sent only with `REP_CONFIRM_ENABLED` on (off today, not used at launch, D18). The token is
64 lowercase hex characters; any other token is unknown before any call. Both wait 15 s.

```json
{ "action": "confirm-peek", "token": "<64 hex>" }
{ "action": "confirm", "token": "<64 hex>", "answer": "yes" }
```

- `confirm-peek` is read only, so a mail scanner opening the link confirms nothing.
  Success is 200 with `repName` set (`managerName` optional).
- `confirm` sends `answer` `yes` or `no`. Success is 200 with `{"ok":true}`.
- 404: "This link does not work." 410: "This link was already used or has expired."
  Anything else that is not 200 is a failed call: "This is not available right now."
- Under D18 neither answer grants or changes anything a screen or pay reads. Only the Team
  Roster decides managers.

## HSBS 1F: the app (`/refer/<key>`)

One trigger, told apart by `action`. Every body carries the person's own `referralKey`
and nothing else that names them. Name and email always come from the Rep Roster row
that owns the key.

### lookup

```json
{ "action": "lookup", "referralKey": "<key>", "activate": true }
```

`activate` is always `true`: a lookup may set a Pending Rep Roster row to Active and stamp
First Opened On.

Success is 200 with:

```json
{ "role": "Rep", "repName": "Test Rep", "repEmail": "test.rep@henryschein.com", "services": ["HealthFirst"], "isManager": false }
```

- The site reads only the first 4,000 characters of the answer. A longer answer is cut
  there, does not parse, and reads as "This form is not available right now."
- Only `role: "Rep"` opens the app. A missing role or any other value is an unknown key.
- `repName` must be set, `repEmail` must look like an email and `services` must include
  `HealthFirst`, or the key is unknown.
- `isManager` counts only as the JSON boolean `true`. It shows the My Team tab; `team`
  is the real gate. 1F sets it from `Get_manager_rows` (Active Team Roster rows naming this
  person as manager, TEST rows dropped for a real caller), which needs Top Count 5,000 and
  Pagination on with a threshold of 5,001 (FT-1b, 11/22/2026). It was Top 500 with
  Pagination off. That cap could only matter if every row it read was dropped as TEST,
  but no read in 1F is left capped.
- Any manager name, email or status 1F sends is ignored (D18).
- 404, 410 and any other 4xx except 408 and 429: "This link does not work." 408, 429,
  5xx and a timeout (20s): "This form is not available right now."

### submit

Two shapes, one per company (`src/lib/rep-referral-form.mjs`,
`src/lib/rep-staffing-form.mjs`). Every fixed value is set by the site, never the page:

```json
{
  "action": "submit",
  "referralKey": "<key>",
  "submissionId": "<uuid>",
  "leadType": "Practice owner",
  "doctorName": "TEST Office Manager",
  "practiceName": "TEST North Side Dental",
  "officePhone": "303-555-0100",
  "doctorCell": "",
  "doctorEmail": "",
  "jde": "001234",
  "companies": ["HealthFirst"],
  "needs": ["OSHA and HIPAA compliance"],
  "contactFirst": false,
  "preferredContact": "Call",
  "consentText": "<the consent sentence the rep ticked>",
  "notes": "",
  "route": "Partner",
  "referrerRole": "Rep",
  "source": "Rep app",
  "status": "Received"
}
```

- A staffing send has `companies: ["HS Staffing / Recruiting Services (including GoTu)"]`,
  `needs: ["Staffing"]`, its own consent sentence, and `practiceType` (`Private practice` or
  `Group`).
- With `REP_ASK_STATE` on, a HealthFirst send also carries `practiceState`: the practice's
  state as a two-letter USPS code, one of the 50 states or `DC` (`US_STATES` in
  `src/lib/rep-referral-form.mjs`). It is required; a missing or unknown code is refused
  with 422 before any 1F call. HealthFirst splits its reps by state. A staffing send never
  carries it. Turn the switch on only after 1F stores the field.
  On the page the State field is a type-ahead box: a couple of letters list the matching
  states from `US_STATES`, and picking one fills it in. Text that is not one state sends
  no state, so the send is refused the same way. With JavaScript off it is a plain list.
  Either way the body carries the same two-letter code.
- The site refuses, before any 1F call, a company that is off in `REP_APP_COMPANIES`, two
  companies, or none.
- Success is 200 with `{"ok":true}`, read in full. Anything else is not success.
- A retry reuses the same `submissionId`. The site also remembers a good send by key and
  id for 30 minutes and does not post it again.
- The wait is 55 seconds from the page (JavaScript on). With JavaScript off the form
  posts to `/refer/<key>`, which looks the key up first, so the submit waits 55 seconds
  minus the time the lookup took, never less than 5 seconds. Both stay under the 60 s
  function limit.
- 504 or no answer within that wait: "This is taking too long. It may already have gone
  through. Do not send it again. Email Brian at Brian.Gohr@henryschein.com."
  (`TIMEOUT_MESSAGE` in `src/lib/field-form.mjs`).
- 408, 429, 5xx, a 200 without `ok`, or a dropped connection: the site answers 502, "We
  did not get a clear answer. It may already have gone through. Do not send it again.
  Email Brian at Brian.Gohr@henryschein.com." (`UNCLEAR_MESSAGE`, same file).
  The row may exist, so these never say "did not send". The page keeps the same
  `submissionId` for any retry.
- `FIELD_FLOW_URL` not set: 503, "This referral did not send." Nothing reached 1F.
- Any 4xx except 408 and 429: "This link does not work."

### list

```json
{ "action": "list", "referralKey": "<key>" }
```

The site waits 20 s. Its answers for `list` and `earnings` are in "list and earnings
answers" below.

200 `{ "referrals": [ ... ] }`. The site keeps only display fields
(`sanitizeReferral` in `src/lib/track.mjs`): `title` or `id`, `doctorName` (or
`doctor`), `practiceName` (or `practice`), `sentOn` or `created`, `route` (`Partner`
only), `closed`, `signed`, and `lines` (or `cases`) with `company`, `status`, `detail`,
`updatedOn` and the stored choices `solutions`, `practiceType`, `qualified`,
`notQualifiedReason`, `closedReason`, `talkedToDoctor`, and `history` with `on` and `text`. Anything else, an
echoed key included, is dropped. When `doctorName` and `doctor` are both sent,
`doctorName` wins unless it is blank. The same holds for `practiceName` and `practice`.

A referral needs only an id to be kept. A blank `doctorName` never drops it. The rep sees
the practice name, else the doctor name, else "Referral <id>" ("Referral HSBS-F12"). A
manager in `team` sees the practice name, else "Office", never the contact. The lead
screen shows "Contact:" only when both names are filled.

A line needs only `company` to be kept. 1F sends a line's status as `partnerStatus` (the
case's Partner Status), which is blank on a new case until the partner's first update,
because the 3F flows set Status, not Partner Status. Such a line reads "Sent to" its own
company ("Sent to Direct Dental"). Only a referral with no line at all reads "Sent to
HealthFirst".

Every line on a referral is kept, with no per-referral cap (Codex Field audit 11/28/2026,
finding 1). The read limits below (5,000 case lines, 4 MB) are the only bound, so a signed
or closed case in slot 21 counts in Signed, Closed and In progress like any other. The
5,000 counts every case line in one answer (one team member's, in `team`): top-level `cases`
plus the lines nested on each referral, in the older shape too. A referral that sends both
`lines` and `cases` counts the larger. More is a failed read (Codex post-merge review of
PR 71).

**One case classifier (Codex Field audit 11/28/2026, finding 2).** Track's tiles, the lead
screen, My Earnings and the duplicate check all read a case through `caseOutcome` in
`src/lib/case-outcome.mjs`, built on the signed status mapping (LTI-SHARED-011 r4, E16,
signed 11/27/2026, with the r5 hand-back rule). Words match in any letter case.

- Closed Won: Signed, Close won, Won, Closed - Won, Closed Won, Complete. A referral with any
  won case is Signed.
- Closed Lost: Not moving forward, Close loss, Closed - Lost, Lost, Not a Fit, Closed Lost,
  Closed No Sale (and the older Already a customer). A case with Qualified No and Closed
  Reason Not qualified is lost too.
- Parked: Hand back to HSBS, Returned to HSBS, Handed back (and the older Held). Under r5 a
  hand-back stays Parked with or without a revisit date; a dateless one is an HSBS cleanup
  item. Parked is never Closed (Codex post-merge review of PR 72, P1a). Only HSBS recording
  Closed Lost on the case ends it.
- A referral is Closed when every case is won or lost, or 1F sends `closed` and no case on
  it is handed back (an explicit hand-back wins over the old flag). It is Parked
  (bucket `parked`, `counts.parked`) when no case is open and one is handed back. Track's
  line and the lead screen's chip then read "Handed back to HSBS", the lead screen says
  "What happens next: HSBS has this lead back and decides the next step.", and My Earnings
  promises nothing: "Handed back to HSBS. No pay is promised while HSBS has the lead."
  Earned amounts on it still come only from the ledger. When the case My Earnings reads for
  the promise (the HealthFirst case, else the first) is handed back, the referral promises
  nothing even while another case keeps it In progress.
- Plain Closed, or any word the mapping does not hold, is no outcome. The case reads open,
  and its chip and its Track line (`referrals[].lines[].status`) say "Waiting on <company>'s
  update", never Closed or Signed (P1c).
- Qualified follows decision 146: reached (Reached and every stage after it, Qualified Yes
  stored, or the case's `talkedToDoctor` "Yes", even under No change this week, P1b) with no
  Qualified No mark. Talked To Doctor Yes lifts an activity or sent stage to the Qualified
  rung only when there is no Qualified No mark; the contact still counts as reached. Qualified No alone never closes a case. My Earnings then
  keeps the lead out of Pending and "Up to" and says "Not counted for pay while <company> has
  the lead marked not qualified.", never that it closed.

The classifier says what a case is. Whether it earns stays with the SPIFF Ledger and the
Field eligibility rules. The partner page's own words (`displayStatus`) are unchanged.

Every row counts. The site sorts newest sent first and keeps all of them: Sent, In progress
and Signed are the true totals, and Track draws 50 rows at a time with "Show more". 1F reads
every referral and case line up to 5,000, and the site fails a read over 5,000. The two
referral reads (`Get_referrals_list_rep`, `Get_team_refs`) need Top Count 5,000 and
Pagination on with a threshold of 5,001, because with Pagination off SharePoint stops at the
Top Count (200 until FT-1) with no error. The threshold is one over the limit on purpose: a
rep with 5,001 referrals then reaches the site as 5,001 rows and fails the read, where a
threshold of 5,000 would hand the site a full-looking list of exactly 5,000. The case reads (`Get_cases_all_rep`,
`Get_cases_all_team`) take the same settings (Top Count 5,000, threshold 5,001), and the
site fails an answer with more than 5,000 case lines (`CASE_READ_MAX`).

**One case read, not one per referral (FT-4, 11/22/2026).** 1F used to read Service Cases
once per referral, one referral after another, at about 0.6 s each: 22 referrals took 15 to
20 s and 207 took about two minutes, so every Track, Earnings and My Team read at that size
timed out. 1F now reads a rep's cases once (`Get_cases_all_rep`, and `Get_cases_all_team`
once per team member) with the filter `Referral/Id ge <lowest referral id> and Referral/Id
le <highest>` on the indexed `Referral` column, keeps only lines whose referral is the
rep's own (`Mine_cases_rep` / `Mine_cases_team`), and sends them beside the referrals:

```json
{ "referrals": [ { "id": 12, "title": "HSBS-F12", "...": "..." } ],
  "cases": [ { "referralId": 12, "company": "HealthFirst", "...": "..." } ] }
```

Each line carries `referralId` (the Referrals item id) and the same fields as before. The
site puts each line back on its referral (`attachCases` in `src/lib/field-flow.mjs`), so
everything after the read sees the old shape. A line whose `referralId` matches no
referral in the answer, `cases` that is not a list, or more than 5,000 lines is a failed
read, never a line dropped. An answer with no top-level `cases` (lines already on each
referral) still reads as before. In `team`, each signed-up member carries its own `cases`
beside its `referrals`, and the site works out each referral's `reached` from its lines
(a line with `talkedToDoctor` "Yes") when 1F does not send it. Past 5,000 items in a list,
a filtered read needs its filter column indexed: Referrals `Referring_x0020_Rep_x0020_Email` and Service Cases `Referral`.

**History from the Status Log (G2, 11/22/2026).** Each line in `cases` (rep `list` and each
member in `team`) also carries `statusLog`: the case's `Status_x0020_Log` text as stored,
one event per line, oldest first, lines split by a line feed. Blank or missing means no
history. The site reads it into the referral's `history` (`src/lib/status-log.mjs`) and
leaves it off the line:

- A leading `YYYY-MM-DD ` (or `M/D/YYYY `) is the entry's `on`. A line with no date keeps
  its text with a blank `on`, which shows on the timeline with no date and never in the feed.
- The flows' bookkeeping tags `[s:...]` (7F save), `[r:...]` (7H reply) and `[esc:...]`
  (7G escalation) are removed.
- An escalation line (`<date> escalated to Brian [esc:...]`) is dropped. It is HSBS's own
  follow-up, never the partner's.
- A referral with two cases merges their entries by date. One day keeps log order. Each
  entry keeps its own case's `company` (and `solutions`), so one partner's step never reads
  as the other partner's.
- The newest 50 entries per referral are kept.

When 1F sends a non-empty `history` on a referral itself, that wins and `statusLog` is not
read. A rep's timeline and feed show each entry in the spec's step words, or the entry's
own words when the map knows none of it (the partner's note can show there). A manager's
view keeps only mapped steps. 7H's `<partner>: replied by email` reads "<partner> sent an
update by email".
More than 5,000 referrals, or an answer over 4 MB, is a failed read ("Your referrals did not
load."), never a short list. The same holds for each member's referrals in `team` (inside
that answer's 2 MB limit).

**`updated` (sheet PU, piece E).** 1F (new site) sends a case's `updated` from Last Partner
Update, not Modified: `@coalesce(item()?['Last_x0020_Partner_x0020_Update'], '')` in
`Select_cases_rep` and `Select_cases_team`. Only a partner save (7F) or a partner reply
(7H) stamps it, so a flow's own write to a case (7G's miss count) never reads on Track as an
update. A blank `updated` falls back to `lastTouch`, then to the referral's sent date, as
before.

**Last updated and What happens next (Brian, 11/21/2026).** The rep's lead screen shows two
lines under the chip, worked out on the server (`leadViews` in `src/lib/rep-lead.mjs`) from
what `list` already sends: "Last updated <date>." is the main line's `updated` (else
`lastTouch`, else the sent date, as above), and "What happens next: ..." follows the chip's
own words (`nextWords`), so it never disagrees with the chip and promises no time. A
manager's view (My Team) carries neither. No new flow field.

### Duplicate check (`/api/referral-check`, Brian 11/21/2026)

Before a new send, the page posts `{ referralKey, company, practiceName, jde }` to
`/api/referral-check`. The site reads the rep's own `list` (the same body and cache as
Track, and the same lookup that must confirm a Rep key) and answers 200
`{ "warning": "<words>" }`, or `{ "warning": "" }` for none. It sends nothing new to 1F and
writes nothing. It warns, never blocks: the page shows the words once, and Send again for
the same office sends it.

- A match is a referral still in progress whose line for the same company (HealthFirst or
  Staffing) is not closed, signed or closed as not qualified, with the same practice name
  (letter case, spaces and punctuation ignored, `&` read as `and`) or the same JDE (as text,
  so leading zeros count). A referral with no line yet counts as HealthFirst
  (`src/lib/rep-duplicate.mjs`).
- 1F `list` sends no JDE today, so only the name matches. The JDE match works, with no site
  change, once 1F adds `jde` to each list row (`Append_referral_rep`, a Referrals
  `JDEAccount` read). The JDE is read on the server only and is never in an answer.
- The check sees only this rep's own referrals, never another rep's.
- A bad key is 404 before any call, and a key the lookup refuses (or a role not `Rep`) is
  404. Any other failure, a timeout or the rate limit (30 per key per 10 minutes) answers no
  warning, so the send goes on to `/api/referral`, which checks the key again.
- The page starts the check when the practice name or JDE is filled in, and Send waits for
  it at most 5 seconds ("Checking"), then sends with no warning. A retry of a send with no
  clear answer is never checked. With JavaScript off there is no check.

### earnings

```json
{ "action": "earnings", "referralKey": "<key>" }
```

200 `{ "rows": [ ... ] }`: the person's own SPIFF Ledger rows, Payee Role `Rep`. The site
reads `referralId`, `practiceName`, `company`, `practiceType`, `event` (`Reached` or
`Signed`), `amount`, `status` (`Waiting`, `Paid`, `Pending review`, `Void`), `earnedOn`,
`paidOn`, `voidReason`, `disputed`, `payeeRole`. `company` may be the company key
(`HealthFirst`, `Staffing`), its Solutions value, or its exact screen name (`Direct
Dental`); blank is HealthFirst and anything else names no company but still counts in the
totals. Live 1F sends the ledger's Payer here (`Direct Dental` on a staffing row), and the
site reads it as `Staffing` (LOOPS L2, 11/22/2026). The team answer's ledger rows read the
same way. `/api/earnings` answers 404 while
`REP_PAY_ENABLED` is off. The site waits 20 s. More than 5,000 rows is a failed read
("Your earnings did not load."), never earnings cut short. 1F's `Get_ledger_rep` needs Top
Count 5,000 and Pagination on with a threshold of 5,001, for the reason given under list
(FT-1b, 11/22/2026).

### list and earnings answers

Both also need the lookup to confirm a Rep key (What must stay true, below). The words
are "Your referrals did not load." for Track and "Your earnings did not load." for
earnings.

| 1F answers | Site |
|---|---|
| 200 with `referrals` (list) or `rows` (earnings) as a list | Shows them |
| 4xx other than 408 and 429 | 404 "This link does not work." |
| 3xx, 408, 429, 5xx, a 200 without the list, or non-JSON | 502, did not load |
| No answer in 20 s | 504, did not load |
| `FIELD_FLOW_URL` not set | 503, did not load. Nothing reached 1F |

### team

```json
{ "action": "team", "referralKey": "<key>" }
```

200 `{ "team": [ ... ], "managerRows": [ ... ] }`: every Active Team Roster row whose
Manager Email is this person. Each member has `name`, `role`, `signedUp`, and when signed
up `email`, `registeredOn`, `referrals` and `rows`. `managerRows` are this person's own
ledger rows with Payee Role `Manager` and event `Signed`. The site drops a Manager row with
any other event, `Reached` included. Only 404 means "no team"; every other failure is
"Your team did not load." The site waits 25 s. More than 200 members, more than 5,000
`managerRows`, more than 5,000 `rows` for one member, or a body over 2,000,000 characters,
is a failed call, never a team cut short. 1F's `Get_team_rows` (Team Roster),
`Get_manager_ledger` and `Get_rep_ledger` (SPIFF Ledger) need Top Count 5,000 and
Pagination on with a threshold of 5,001, for the reason given under list (FT-1b,
11/22/2026). `Get_team_rows` was Top 200 with Pagination off, so a 201st member was dropped
with no error and the 200-member check could never fire. Since FT-4 (11/22/2026) 1F reads
the members 20 at a time (`Each_team_row` concurrency 20). Every Team Roster row adds
exactly one item to the answer (a Disabled rep adds a marker that 1F drops), and 1F answers
500 unless the count matches, so a member is never missing from a team that loaded. The raw answer stays on
the server; `src/lib/rep-team.mjs` shapes what the browser gets (no rep email, no key).

## HSBS 7F Field partner (`/update/<key>`)

The partner update page (sheet PU, `docs/build/field-partner-updates.md`, pieces A and B).
`<key>` is a Partner Links Link Key: 40 hex characters. Any other key is 404 before any
call. Every body carries `key` and nothing that names a person. 7F is the gate: it finds
exactly one Active Partner Links row with the key and lists or writes only that partner's
open cases, Test matching the row. `src/lib/partner-flow.mjs` is the only module that posts
to 7F. Waits: 20 s for `leads`, 55 s for `save`.

### leads

```json
{ "action": "leads", "key": "<40 hex>" }
```

200 `{ "partner": "<Partner Links Title>", "leads": [ ... ] }`. Each lead: `id` (Service
Cases item id), `ref` (the Referrals Title: `HSBS-F<n>`, or `HSBS-A<n>` for the 12 moved
from the old site), `practice`, `contact`, `company`, `introducedOn`,
`status` (Partner Status), `talkedToDoctor`, `meetingDate`, `nextUpdateDue`,
`missedUpdates`, `askOffices`, `dealValue`, `parkedUntil`. Dates are `yyyy-MM-dd`. The site keeps only these (`readLead`); anything
else, a phone, email or JDE included, is dropped. A lead with a bad `id` or `ref` is
dropped. More than 500 leads is a failed read. The page sorts overdue (Missed Updates above
0) first, then by due date.

`askOffices` (since 11/22/2026) is `true` only for a Direct Dental lead (Service
`HS Staffing / Recruiting Services (including GoTu)`) whose Referrals row has
`RepPracticeType` `Group` and that is not qualified yet (Qualified not Yes, Partner Status
not Reached, Meeting set, Meeting held or Proposal or agreement sent). The site reads only an
exact `true`, and only with `PARTNER_OFFICE_CHECK` on; anything else is `false`.

`dealValue` (since 11/25/2026) is the case's stored `Deal Value Year 1` as a string of whole
dollars (`"25000"`), or `""` when it is blank. `readLead` keeps it only with
`PARTNER_DEAL_VALUE_ENABLED` on (then always, blank when 7F sent nothing, a number that is
not whole, or more than 9,999,999); off, the lead has no `dealValue` key. The page pre-fills
the field from it.

`parkedUntil` (since 11/27/2026) is the case's `Park Revisit Date` (`yyyy-MM-dd`) while the
case is parked, else `""`. A case is parked when `Parked On` is later than `Park Returned On`
(blank counts as never). `readLead` keeps it only with `PARTNER_PARKED_ENABLED` on (blank
when it is not a real date); off, the lead has no `parkedUntil` key. The page shows "Parked
until <date>" on the Stage line and offers Pick it back up.

### save

```json
{
  "action": "save",
  "key": "<40 hex>",
  "submissionId": "<uuid>",
  "updates": [
    { "id": 36, "choice": "meeting", "talkedToDoctor": "Yes", "meetingDate": "2026-11-24",
      "signedDate": "", "signedProduct": "", "closedReason": "", "note": "", "offices": "",
      "dealValue": "25000" }
  ]
}
```

`dealValue` is in every update only while `PARTNER_DEAL_VALUE_ENABLED` is on; off, the key is
absent and the body is exactly as before. `parkDate`, `parkReason` and `parkedBy` are in
every update only while `PARTNER_PARKED_ENABLED` is on (blank unless `choice` is `parked`);
off, the keys are absent.

1 to 50 updates, each lead once, only the leads the partner touched. `choice` is one of
`trying`, `qualified`, `dq_noanswer`, `dq_notinterested`, `meeting`, `proposal`, `signed`,
`lost`, `nochange` (`STAND_CHOICES`, one list since 11/20/2026: qualify first, then the
deal). Since 11/21/2026 the page no longer offers `dq_notinterested` (one Disqualified
only); the save still takes it, and 7F still stores it as below. `nochange` is a tick box
under the stage list on the page, not a stage. The site checks every update first (`checkUpdate` in `src/lib/partner-form.mjs`) and
sends fields that don't belong to the choice blank. The page no longer asks "Have you talked
to the doctor?": the site sets `talkedToDoctor` from the choice (`TALKED_FOR`): `Not yet,
still trying` for `trying` and `dq_noanswer`, blank for `nochange`, `Yes` for the rest. `meeting` (page label "Demo set") needs a `meetingDate` today or
later; `signed` a `signedDate` not after today, `signedProduct` up to 100; `lost` a
`closedReason` of the five (`No response` is the `dq_noanswer` choice now); `note` is
optional, one line, up to 300. Today is Eastern time. The two day rules (meeting today or
later, signed not after today) are checked by the page and by 7F, not by
`/api/partner-save`, so a resend after midnight still reaches 7F's tag check. 7F skips the
day rules on a save whose tag it already holds on any of its cases.

Office count (Brian, 11/22/2026 12:10 PM ET: before a Direct Dental Group lead pays the
rep $200, the partner confirms the office count). `offices` is `yes` (3 or more locations),
`no` or blank; anything else is 422 `bad_value` from the site and from 7F, nothing written.
The site sends it only on `qualified`, `meeting`, `proposal` and `signed` (blank on the
rest). On a lead with `askOffices` the page asks "The rep marked this practice as a group.
Does it have 3 or more locations?" when one of those four is picked, and will not save
without an answer. 7F writes Service Cases `OfficeCountConfirmed` (text) `Yes` or `No` in
the same write as Qualified Yes, only when the case is Direct Dental, its Referrals row says
`Group`, and the case was not qualified before this save. Any other `offices` is ignored. A
blank answer (an older tab, the switch off) writes nothing. HSBS 10 pays the group amount
only when `RepPracticeType` is `Group` and `OfficeCountConfirmed` is `Yes`; otherwise the
private practice amount. HSBS 10 writes the qualified award once, so an answer must come
on the save that qualifies the lead; a later one changes nothing. A page or 7F older than
this change never sends or writes `offices`.

Year 1 deal value (Brian, 11/25/2026, so emails and the Field Board carry a real number).
`dealValue` is whole dollars as digits, `0` to `9999999`, or blank. The page asks "Year 1
deal value in dollars, your best guess (optional)" on `meeting`, `proposal` and `signed`,
pre-filled with the stored value, and is never required. The page drops `$`, commas and
spaces before the check, and sends blank when the partner leaves the stored value as it is,
so a resave does not restamp the date. The site (`checkUpdate`, with the switch on) sends it
only on those three choices, blank on the rest; anything but digits in range on one of them
is 422 `bad_value` with field `dealValue`, nothing posted. With the switch off a sent
`dealValue` is ignored and none reaches 7F. Blank means "leave the stored value as it is",
never "clear it". When it is not blank, 7F writes Service Cases `Deal Value Year 1`
(Currency, 0 decimal places) and stamps `Deal Value Year 1 Updated` (Date and Time, now) in
the same write as the rest of the update. A missing `dealValue` (an older page) is blank.
7F older than this change ignores the key.

Parked (Brian, 11/26/2026 11:59 PM ET; rules in LTI-SHARED-001 r8 "Parked rules", checks E20
to E26; written go to edit 7F 11/27/2026 12:01 AM ET). Two more choices, only with
`PARTNER_PARKED_ENABLED` on and never with a legacy `talkedToDoctor`:

- `parked` ("Set aside for later (Parked)", every open lead). `parkReason` (one line, up to
  300) and `parkedBy` (the saver's typed name, one line, up to 100; the link is shared per
  company) are required. Missing either is 422 `bad_value` with field `parkReason`,
  `parkedBy`, or `parkReasonBy` when both are missing, and nothing is written, even when the
  date is missing too (E21). `parkDate` is blank or a real business day (no weekend, no Field
  holiday) after today and at most 737 days out. The page and 7F both check it; 7F checks it
  against a list it builds (`Park_days`, today minus 7 to today plus 737, business days only),
  so an impossible date such as `2026-12-99` is 422 `bad_value` before any write. On a retry
  of the same `submissionId` the day may be today or a past business day up to 7 days back.
  7F never writes `talkedToDoctor` on `parked` or `unpark`, whatever the body carries.
- `unpark` ("Pick it back up", offered only on a parked lead). No other field. On a case that
  is not parked when 7F checks it: 422 `reload`.

Parked is a side state, outside Closed, never a win or a loss. 7F never writes a new Partner
Status for it, so HSBS 10, 7G and every reader of Partner Status or Qualified see no new
value. Service Cases columns (sites/HSBSField): `Parked On` (Date and Time), `Park Revisit
Date` (Date), `Park Reason` (text), `Parked By` (text), `Park Origin` (text, Partner Status
at the park save, the origin rung, `No update yet` when blank; a park of a parked case keeps
the first origin) and `Park Returned On` (Date and Time).

7F decides everything that depends on park state (the origin, the return stamp, the No change
due date, the "Back from Parked" words) from the fresh read of the row on each write attempt,
not from its earlier list read, so two saves that overlap cannot undo a park or return a case
twice (Codex S8 verify 1, P0).

- `parked` with a date (E20): Partner Status, Qualified and Talked To Doctor unchanged. 7F
  writes `Parked On` now, `Park Revisit Date`, `Park Reason`, `Parked By`, `Park Origin`,
  Next Update Due = the revisit date, Missed Updates 0, and the Status Log line "Parked until
  <date> by <name>. Reason: <reason>." 7G asks only on a due date, so asks pause until the
  revisit date and resume on it, and the case stays parked (E24). A missed revisit date makes
  the lead Overdue the usual way (E23). Parking a parked lead again moves the date.
- `parked` with no date (E22): stored as `lost`: Partner Status Not moving forward, Closed
  Reason `Parked without a revisit date`, Closed On today, no park columns. The answer is
  the usual 200; the site adds `parkNoDate` (count) to its answer, and after the reload the
  page says "Saved as Closed Lost, no revisit date." (only on a full save).
- Return (E25): `unpark`, or any choice but `nochange` and `parked` on a parked case, writes
  `Park Returned On` now and the Status Log adds "Back from Parked to <origin>."; who and when
  are `Partner Updated By`, `Last Partner Update` and `Park Returned On`. The case is back on
  its origin rung (Partner Status never left it), then moves as the choice says. A stage save
  on a parked lead returns it. No correction row. `unpark` keeps Partner Status and
  sets the next due date as `nochange` does.
- `nochange` on a parked case keeps it parked; before the revisit date the next due date
  stays the revisit date.
- A closed case cannot be parked (E26): the page lists only open leads, and 7F answers 422
  `reload` for a closed case, as for every choice.

A page loaded before 11/20/2026 still sends its own `talkedToDoctor` answer. An update that
carries one gets the old rules, so an open tab or a retry of a partly written save still
reaches 7F: `talkedToDoctor` must be one of the three Talked To Doctor choices and is sent
as is; `choice` is one of `meeting`, `proposal`, `signed`, `lost`, `handback`, `nochange`;
`handback` needs a note; `lost` also takes `No response`. 7F accepts all of these. The new
page never sends `talkedToDoctor` or `handback`.

What 7F stores per choice (the words are placeholders until HealthFirst sends its
Salesforce picklist; every stored value is an existing column choice):

| choice | Partner Status | Qualified | Closes the lead | Email to Brian |
|---|---|---|---|---|
| `qualified` | Reached | Yes | no | no |
| `trying` | Trying to reach | unchanged | no | no |
| `dq_noanswer`, `dq_notinterested` | Not moving forward | No, Not Qualified Reason `Other`, Not Qualified Note the label, Closed Reason `Not qualified` | yes | "Field lead disqualified: <ref>" |
| `meeting`, `proposal`, `signed` | Meeting set, Proposal or agreement sent, Signed | Yes | `signed` only | no |
| `lost` | Not moving forward | unchanged, Closed Reason as sent | yes | no |
| `nochange` | unchanged | unchanged | no | no |
| `parked` with a date, `unpark` | unchanged (park columns as above) | unchanged | no | no |
| `parked` with no date | Not moving forward, Closed Reason `Parked without a revisit date` | unchanged | yes | no |

Next Update Due after a save (Brian, 11/22/2026): a lead still in qualification is asked
every 2 business days, a qualified lead once a week on Friday. `trying`, and `nochange` on a
lead that is not qualified: today + 2 business days. `qualified`, `proposal`, and `nochange`
on a qualified lead (Qualified Yes, or Partner Status Reached, Meeting set, Meeting held or
Proposal or agreement sent): the coming Friday, never today; a Friday on `Holidays` moves to
the next business day. `meeting`: 1 business day after the demo date, as before. Closing
choices clear it. 7G (a missed due date) and 7H (an email reply) set the next due date the
same way: the coming Friday for a qualified lead, 2 business days for the rest. 7G lists an
overdue qualified lead only on its due day, not on every daily ask.

Four tries close a lead (Brian, 11/22/2026). A `trying` save on a lead that is not qualified
and already has 3 Status Log lines with ": Trying to reach." (not counting a line carrying
this save's own tag) is stored as `dq_noanswer`: the row above, with the Status Log line
"Disqualified, no answer after 4 attempts. Closed on the 4th Not reached yet update." and the
disqualify hand back through the Outbox. The answer is the same `{"ok":true,"saved":n}`, and
the lead leaves the page. A resend of the same save finds the tag and writes nothing twice.
The page's Not reached yet hint says a 4th one closes the lead.
A lead closed this way (or saved as `dq_noanswer`) reads on My Earnings as "Not paid:
HealthFirst marked this lead as not qualified (no answer after 4 attempts)" (Direct Dental
for a staffing lead): HSBS 10 reads the note when the reason is `Other` (11/22/2026, pay
sheet rule 3 under W11). 1F and the site pass the void reason through unchanged.

The Status Log line uses the page label ("Qualified", "Disqualified, not interested", "Demo
set"). Track reads those labels (`stepWords` in `src/lib/rep-lead.mjs`): "HealthFirst
qualified the lead", "Closed: did not qualify", "Meeting set". A closed lead leaves the
page; Qualified Yes with Reached is what the pay promise reads as reached and qualified.

| 7F answers | Site |
|---|---|
| 200 `{"ok":true,"saved":n}`, n equal to the updates sent | Success, "Saved n updates." Nothing else is success: a 202, a 200 without `ok` true and a whole `saved`, or non-JSON is no clear answer |
| 200 `{"ok":true,"saved":n}`, n from 1 to one below the updates sent | Partial: 7F skipped a lead that closed or moved between its check and its write. "Saved n of m updates. k leads closed or changed while you worked and did not save. The list below is current." |
| 200 `{"ok":true,"saved":0}` | Nothing saved: "Nothing saved. This lead (These m leads) closed or changed while you worked. The list below is current." |
| 200 with `saved` above the updates sent | Breaks the contract. The site answers 502 and treats it as no clear answer, so Save resends the same `submissionId` |
| 404 | "This link does not work." |
| 410 (Key Expires past or blank) | "This link has expired. Use the link in your latest email." |
| 422 `{"error":"reload","id":n}` | "Lead HSBS-F<n> changed. Reload the page." Nothing was written |
| 422 `{"error":"bad_value","id":n}` | Names the lead. Nothing was written |
| 3xx, 408, 429, 5xx, timeout | "This is taking too long. It may already have gone through. Press Save again; it will not save twice." |

`/api/partner-save` answers the page 200 `{"ok":true,"saved":n,"sent":m,"partial":bool,"message":"..."}`
(plus `parkNoDate` with `PARTNER_PARKED_ENABLED` on); `sent`, `partial` and `parkNoDate` are
the site's own fields, so 7F is unchanged. With `parkNoDate` above 0 the reload adds `&nd=<k>`. After a save the page
reloads with `?saved=<n>&of=<m>`, so partial and zero words survive the reload, then drops
the counts from the address so a refresh does not repeat them. A count pair that does not
add up (`saved` above `of`, `of` outside 1 to 50, not whole numbers) shows no words. A page
opened before this change reloads with `?saved=<n>` alone, read as a full save.

A save with no clear answer keeps its `submissionId` and the exact updates; the answers
lock and Save resends them. 7F tags each Status Log line `[s:<submissionId>]` and skips a
case that already holds the tag, so a resend writes nothing twice.

Since 11/22/2026 (FT-5) 7F takes at most 50 updates per save (more is 422 `bad_value`, as
before) and works them 50 at a time. After writing it reads the posted cases again and answers
200 only when every posted case that is still open and the partner's carries this save's tag;
otherwise 503, which the site already treats as no clear answer, so the page resends the same
`submissionId` and 7F writes only the cases still missing the tag. A 50-lead save answered in
25 s on TEST (the site waits 55 s). No request or answer shape changed.

### Field Notify Outbox and HSBS 7N (no site change)

The site never reads or writes the Field Notify Outbox list and never calls HSBS 7N. 7N is a
scheduled flow that retries failed field notifications from that list (sheet PU, piece E).
No request or answer in this contract changes. Since 11/22/2026 (FT-2b) 7F writes a
disqualify hand back to the Outbox and sends it from there. The `save` answers are the same.
A failed send still answers 200. A failed Outbox lookup or row create answers 503, which the
site already treats as no clear answer: the page resends the same `submissionId`, 7F finds
the case already written, and makes the Outbox row then. Since 7N v5 (11/22/2026) 7N also
retries real rows, and a real row may mail only the addresses on 7N's `Real_to` list (Brian
only today). FT-2c (7G asks) will add Outbox writes inside 7G and updates this note if
anything changes.

### HSBS 10M monthly payout (no site change)

The site never calls HSBS 10M. 10M makes the monthly payout list from SPIFF Ledger `Waiting`
rows and emails it to Brian only, who forwards it to Alexa (pay sheet, 10M build record,
11/22/2026). It replaces 10B and 10P. When Brian confirms Alexa paid, 10M sets those rows to
`Paid` with Paid On, which `earnings` and `team` already send as `status` `Paid` and `paidOn`.
No request or answer in this contract changes, and no mail goes to a rep or a manager.
Since 11/22/2026 4:09 PM ET both 10M flows are Off under TSM pay plan v3.4 until 10M honors
`RealPayoutsOn` (pay sheet, V3.4 stabilization record). The v3.4 Task 2 build makes every Real
10M mode stop, with one Ledger Run Errors row and one failure mail to Brian, unless exactly one
Ledger Settings `Live` row has `RealPayoutsOn` Yes and LedgerTestOnly No (pay sheet, V5). TEST
runs do not need it. Live since 11/22/2026 4:42 PM ET; both 10M flows stay Off (pay sheet,
V6). Earnings and My Team are unchanged.
The v3.4 Task 3 build (offline, not live; pay sheet, V7) makes each list one frozen payout
manifest: Resend sends the same frozen list, a new hand mode Forwarded records that Brian
forwarded that exact version, and Paid needs the Manifest ID, version, line count, total and a
Confirmation ID. It adds a `PayoutManifest` column to SPIFF Ledger. No request or answer in this
contract changes. Live since 11/23/2026 (pay sheet, V8): the column and lists exist, both 10M
flows carry the Task 3 build (by hand with the 11/23 Paid fix), both stay Off, and
`RealPayoutsOn` stays No until Brian releases the first real payout.

### Rep thank-you mails (no site change)

The site never calls the rep thank-you mails. HSBS 10 writes one Field Notify Outbox row of kind
`Rep thanks` when a rep's lead qualifies and again when it signs, and HSBS 7N sends it (build sheet RT,
`docs/build/field-rep-thanks-mail.md`, 11/24/2026). The mail names the doctor, the practice, the account
number and the stage amount, and carries no app key or link. It can reach a rep only when Ledger
Settings `WinEmailOn` is Yes (HSBS 10 checks it when it makes the row and 7N checks it again before it sends), only for a rep on the Rep Roster, and never for a TEST case, which mails Brian
only. The stage amount is the ledger amount, so the mail agrees with My Earnings (Awaiting payment).
`public/logos/hsbs-email-logo.png` is the mail logo. Nothing in `earnings`, `list` or `team` changes.

## HSBS GW: the Field gateway (no page uses it yet)

Brian, 11/26/2026 (card, "Approve one gateway flow that site code posts to, including sending
mail through it?", answered Yes): Field logic moves from flows into tested code, and one small
flow does the reading, writing and mailing for that code. `src/lib/gateway.mjs` is the only
module that posts to it. Nothing in `src/pages` calls it yet; the first user is the intro job
(the U1 build spec in the project's field-rebuild folder). Until the flow is built and
proven on TEST, `GATEWAY_ENABLED` stays off and nothing is posted.

Every call is a POST of JSON with header `X-GW-Secret`. Success is HTTP 200 with `{"ok":true}`
after the write or mail is done. A 202, a timeout or non-JSON on a write or send is "maybe": it
may have happened, so the code never resends a mail or creates a second row on that alone.
Waits: 20 s read, 55 s create and patch, 30 s send.

| op | Body | 200 answer |
|---|---|---|
| `read` | `list`, `select` (column names, blank for all), `where` (up to 10 clauses `{column, op: "eq" or "ne", value}`, all must match, plus at most one `{column: "ID", op: "gt", value: n}` with a whole number), `top` (1 to 500). No `skip` | `{"ok":true,"items":[{"id":n,"etag":"...","fields":{...}}],"next":n or null}`. `next` is the last row's id when more rows may match, else null. More than 500 rows, rows out of id order, or a `next` that is not the last id is a failed read |
| `create` | `list`, `fields` | `{"ok":true,"id":n,"etag":"..."}` |
| `patch` | `list`, `id`, `etag`, `fields` | `{"ok":true,"etag":"..."}`. The etag is the version this write made, taken from the ETag header of the write's own answer, never from a later read. No etag in the answer is "maybe" |
| `send` | `to[]`, `cc[]`, `replyTo`, `subject` (one line), `html`, `importance` | `{"ok":true}` |

A `where` clause may name the column `ID`, the row id. Rows come in ascending `ID` order.
Paging is by id, never by offset, because SharePoint REST ignores `$skip` on list items
(Microsoft Learn, "Use OData query operations in SharePoint REST requests", Page through
returned items). To read the next page, the code adds `{column: "ID", op: "gt", value: next}`.
The flow builds `$filter=<clauses> and ID gt n&$orderby=ID asc&$top=<top>` and sets `next` to
the last id when it returned `top` rows. `read` and `patch` use SharePoint internal column names as keys. The flow answers choice columns as plain
text and multi choice columns as lists of text, so the code never sees a `{"Value":...}` object.

Other answers: 401 wrong or missing secret (the site reads it as config), 403 `not_allowed`
(list, column or recipient off the allowlist, nothing written or sent), 412 stale etag (nothing
written), 400, 404 and 422 a clear no.

What the flow enforces, whatever the code sends:

1. Lists: Referrals, Service Cases, Routing, Rep Roster, Field Settings, Field Send Log.
2. Columns: a per list, per op allowlist. A column not on it is 403 and nothing is written.
3. No delete op. No op returns a Referral Key, a Link Key or a roster key.
4. Recipients: every `to` and `cc` address must be on the Gateway Mail Allow list. A new real
   recipient is a new row there, and CLAUDE.md says that needs Brian's go.
5. Secure inputs and outputs on every action that handles a row or a mail, so run history holds
   no names, addresses or bodies.

The client refuses before posting: a list off the allowlist, `top` over 500, a `skip`, a filter that is not
`eq`, `ne` or one `ID gt`, empty or nested `fields`, a bad id or etag, a mail with no recipient, an invalid
address, more than 20 addresses, or a subject with a line break. `src/lib/gateway-fake.mjs` is the
in-memory store with the same four operations and fault injection that job tests use.

### The live flow (TEST proven 11/29/2026)

"HSBS GW Field gateway (new site)" is built by `docs/build/gateway/build_gateway_package.py` from
`docs/build/gateway/allowlist.json`. To change a list or column, edit the allowlist, rebuild with
`--update`, and import as Update onto that flow only. An Update import turns the flow Off; turn
it back On. The trigger URL stays the same. The build refuses `createArray()` with no
arguments and `removeProperty()` on a name with a dot, because both import fine and then fail
at run time. It also refuses a create, patch or send that may retry: a call that timed out
may have worked, and the connector's own retry would write or mail twice, so these actions
use `retryPolicy` none and the caller gets "maybe". The live flow gets this with the secret
rotation import, before anything calls it. A read after the write can return the version
another writer made in between, and a later patch with that etag would overwrite that writer
unseen (Codex review of PR 76, P2). The build refuses a patch that answers anything but the write's
own ETag header (no fallback), and any SharePoint read in the patch branch, at any depth. Before anything calls the gateway, re-run the G0 patch checks on a TEST row after
the rotation import: patch with etag E1 answers E2, a patch with E2 answers 200, a patch with E1
answers 412. Also re-run the skip check: a read with `where` Title `eq` the text
"skip" answers 200, and a read with a top-level `skip` answers 400. The read guard refuses only a
top-level `skip` property; the first build searched the whole body text and refused that Title
(Codex review of PR 76, P2). A failure inside `read` answers 502 `failed`. A failure before the mail step in
`send` answers 400 `failed` (no mail went out).

G0 probe on TEST rows (Field Send Log rows 1 to 3, Gateway Mail Allow holding only Brian's own
address), all passed: wrong secret 401; list, column and op off the allowlist 403 or 400;
create; patch with the current etag; patch with an old etag 412; missing row 404; `eq`, `ne`
and `ID gt` paging with the right `next`; two `gt` clauses, a negative id and `skip` 400;
reads of Routing, Referrals, Service Cases, Rep Roster and Field Settings return only allowlisted
keys and no `odata` keys; a send with any address off the allow list 403 and nothing sent; one
TEST mail to Brian 200. Run history shows "Content not shown due to security configuration" for
the trigger and the secret step. Reads took about 2 to 4 s, writes 1 to 3 s.

No caller yet: `GATEWAY_ENABLED` and `INTRO_CODE_ENABLED` stay off and `GATEWAY_FLOW_URL` and
`GATEWAY_SECRET` are not set in Vercel. The secret is rotated (new package, Update import)
before the URL and secret move into Vercel.

### Intro job (`POST /api/jobs/intro`, lean rebuild U1)

A timer flow posts here every 2 minutes with header `X-Job-Secret` and no body. It replaces the
two 3F intro flows once Brian switches it on (not before Fri 12/4). Everything goes through
`src/lib/gateway.mjs`. The site still sends no mail itself.

- Reads new Referrals (Source Rep app, Route Direct to partner, Introduced On blank, at least 120
  seconds old), the Routing rows and Field Settings.
- Per partner name, in this order: create the Service Case, claim a Field Send Log row, send the
  mail, mark the case Sent. The referral is stamped last, and only when every known name is done.
  A retry does only the missing step.
- A send with no clear answer is logged Maybe, is never sent again, and raises one alert. A failed
  send is tried again after 5 minutes, and alerts at the third try.
- A company with no Routing row gets no case and no mail, and one alert a day. An unroutable
  partner gets a Held case and a "NOT SENT, forward manually" mail to MailOwner.
- The tail stops starting new referrals 25 seconds into the run, and no referral starts after 40
  seconds (the function limit is 60). The rest count as `deferred`. The next run picks them up.
- Each run works at most 25 referrals in two passes, each one page read with `ID gt` a cursor kept
  on the lock row. The sweep goes first, with up to 5 referrals and 10 seconds from when it starts, over older open
  referrals from `Tries` up to the head `CaseId`, then wraps to the top. The tail then takes new
  referrals after `CaseId` with the rest of the run. So a failed send is still retried, or a maybe
  still alerted, however fast new ones arrive. Spent rows are stepped past at no cost.
- A lock row `lock:intro` in Field Send Log stops overlap and frees itself after 4 minutes. TEST and
  live runs share it, so they never work the same TEST referral at once. A live run keeps its
  cursor on the lock row. A TEST run keeps its cursor on its own row `cursor:intro:test` (Kind
  `cursor`), so it never moves the live one.
- TEST scope (the default, `INTRO_SCOPE` not exactly `live`). The gateway points at the live
  Field site, so Referrals and Service Cases also hold real work. The job then runs behind the
  TEST fence (`src/lib/test-scope.mjs`, Codex review of PR 76, P1):
  - Every read of Referrals or Service Cases adds the clause `Test eq true` (the flow writes
    `Test eq 1`), and the fence drops any row that comes back without Test true.
  - A create goes only to Field Send Log, or to Service Cases with Test true. A patch goes only
    to Field Send Log, or to a Referrals or Service Cases row the fence read or made as TEST, and
    never sets Test. Every other write is refused as `not_allowed`, with nothing posted.
  - A mail goes out only when its subject starts `[TEST] `. The gateway's mail allow list still
    applies on top.
  - Proof (`src/lib/test-scope.test.mjs`): with one TEST and one non-TEST referral due, three
    runs give the non-TEST control 0 creates, 0 patches and 0 mail, while the TEST referral gets
    its case, its one `[TEST]` mail and its stamp.
- Answers: 404 flags off, 401 bad secret, 200 `{ok, skipped?, scope, scanned, introduced, held, retried,
  alerts, deferred, dryRun, plan}` (counts only, never a name, address or id), 503 `{ok:false, error}` with
  `settings` or `failed`.

## What must stay true

- The key (Referral Key or Partner Links Link Key) is a secret in the URL, and so is the
  `/confirm/<token>` token. Pages that carry one (`/refer/<key>`, `/update/<key>`,
  `/confirm/<token>`) set `Cache-Control: no-store` and `X-Robots-Tag: noindex, nofollow` on
  every answer, the 404 they give with their switch off included, and load no analytics.
- Track and Earnings return rows only for a key the lookup confirms as a Rep. A key the
  lookup refuses gets 404 and a failed lookup gets 502, even when `list` or `earnings`
  answered (`confirmRep` in `src/lib/rep-reads.mjs`).
- The Track and Earnings cache holds an answer only after the lookup confirms a Rep key;
  errors are never held. A send clears that key's entries only after 1F answers 200
  `{"ok":true}`, and only on the server instance that handled it. A send that timed out
  but was written, or a read on another instance, can show the older list for up to
  `FLOW_CACHE_SECONDS` (45 s by default). Track right after a send and the Refresh button
  read fresh.
- A send with no clear answer (a timeout, a dropped connection, a 5xx) keeps its
  `submissionId` and the exact fields first posted, so a retry resends the same referral.
- Rate limits are per key with a per-IP backstop, so many people behind one office IP are
  never limited, while one key or one address cycling keys is.
- No key, flow URL, email or office detail is ever logged.
