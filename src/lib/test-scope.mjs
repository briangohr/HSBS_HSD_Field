// The TEST fence for a job that writes through HSBS GW (Codex review of PR 76, P1). The gateway
// points at the live Field site, so a TEST rehearsal shares Referrals and Service Cases with real
// work. Wrapped in this fence, a store can only touch TEST rows there:
//   read    Referrals and Service Cases: only rows marked Test, asked of the flow and checked again
//           here, so a flow that ignored the filter still hands back no real row
//   create  Service Cases only with Test true. Field Send Log, the gateway's own list, as before.
//           Every other list: refused
//   patch   Referrals and Service Cases only for a row this fence read or made as TEST, and never
//           the Test column itself. Field Send Log as before. Every other list: refused
//   send    only a mail whose subject starts "[TEST] ". The gateway's mail allow list still holds
// A refusal is a clean 'not_allowed': nothing was posted, so it is never a "maybe".
// Pure: no env, no I/O of its own. The caller picks the scope (intro-job.mjs, INTRO_SCOPE).

import { GatewayError } from './gateway.mjs';

/** Lists that also hold live work. Only TEST rows pass. */
export const SHARED_LISTS = Object.freeze(['Referrals', 'Service Cases']);
/** Lists made for Field code alone (11/29/2026). No live work is kept there. */
export const OWN_LISTS = Object.freeze(['Field Send Log']);
export const TEST_SUBJECT = '[TEST] ';

const refuse = () => {
  throw new GatewayError('not_allowed');
};

/**
 * @param {{ read: Function, create: Function, patch: Function, send: Function }} store
 */
export function testOnlyStore(store) {
  /** Ids of the TEST rows this fence has seen, per shared list. Only these may be patched. */
  const seen = new Map(SHARED_LISTS.map((list) => [list, new Set()]));
  const isShared = (list) => SHARED_LISTS.includes(list);
  const isOwn = (list) => OWN_LISTS.includes(list);

  return {
    async read(query) {
      if (!isShared(query.list)) return store.read(query);
      const select = query.select?.length && !query.select.includes('Test') ? [...query.select, 'Test'] : query.select;
      const where = [...(query.where ?? []), { column: 'Test', op: 'eq', value: true }];
      const answer = await store.read({ ...query, select, where });
      const items = answer.items.filter((row) => row?.fields?.Test === true);
      for (const row of items) seen.get(query.list)?.add(row.id);
      return { ...answer, items };
    },
    async create(req) {
      if (isOwn(req.list)) return store.create(req);
      if (req.list !== 'Service Cases' || req.fields?.Test !== true) refuse();
      const made = await store.create(req);
      seen.get(req.list)?.add(made.id);
      return made;
    },
    async patch(req) {
      if (isOwn(req.list)) return store.patch(req);
      if (!isShared(req.list) || !seen.get(req.list)?.has(req.id) || 'Test' in (req.fields ?? {})) refuse();
      return store.patch(req);
    },
    async send(mail) {
      if (typeof mail?.subject !== 'string' || !mail.subject.startsWith(TEST_SUBJECT)) refuse();
      return store.send(mail);
    },
  };
}
