import { World, at, between, minutesBefore, pullFrom, rule } from './pull-proof-world';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * RE2b PROOF — THE WIN-BACK BUCKETS OF THE PULL. The real `POST /api/confirmation/pull` over the replay's strict database in memory, the clock injected. The win-back pull
 * is its own switch (default OFF): ON, when the new queue has nothing for her the pull hands her the oldest win-back order of the pool (new vs old by the loss date of the
 * cancelled source, oldest first); OFF is today's pull. The pool is never part of the NEW queue.
 *
 * The cooling days are the company rule's default (14), so «new» = lost no longer ago than 14 + 2 (the auto-drop's grace) + 1 days.
 */

let route: () => Promise<Response>;
beforeAll(async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  route = (await import('@/app/api/confirmation/pull/route')).POST;
});
afterAll(() => vi.useRealTimers());

const ids = async (w: World, agent: string, n: number): Promise<(string | null)[]> => {
  const out: (string | null)[] = [];
  for (let i = 0; i < n; i++) out.push((await w.pull(route, agent)).id);
  return out;
};

describe('(i) the new queue is empty: she gets a win-back order — only with the switch on', () => {
  it('ON: the oldest win-back order of the pool, with a history line that says so; OFF: nothing, as today', async () => {
    const w = new World(['a1']);
    w.winback({ id: 'w-new', lostDaysAgo: 4 });
    w.switchWinbackPull(false);
    const off = await w.pull(route, 'a1');
    expect(off.status).toBe(404);
    expect(off.id).toBeNull();
    w.switchWinbackPull(true);
    const on = await w.pull(route, 'a1');
    expect(on.id).toBe('w-new');
    expect(w.line('w-new')).toMatchObject({ why: 'WINBACK_NEW' });
    expect(w.mem.row('order', 'w-new')).toMatchObject({ claimedById: 'a1', confirmationStatus: 'IN_PROGRESS', winbackListUserId: null });
    expect(w.faults).toEqual([]);
  });

  it('with no switch saved at all the pull is today’s, and the pool is untouched', async () => {
    const w = new World(['a1']);
    w.winback({ id: 'w-1', lostDaysAgo: 4 });
    expect((await w.pull(route, 'a1')).status).toBe(404);
    expect(w.mem.row('order', 'w-1').claimedById).toBeNull();
  });
});

describe('(ii) a pool row is never handed while the new queue has an order, and never leaks into it', () => {
  it('a NEW order, a deferred one and a rung one all come first; the pool is last, ON or OFF', async () => {
    const w = new World(['a1']);
    w.order({ id: 'new-1', createdAt: minutesBefore(w.now, 60) });
    w.order({ id: 'noans-1', createdAt: minutesBefore(w.now, 50), confirmationStatus: 'NO_ANSWER', attempts: 1 });
    w.order({ id: 'def-1', createdAt: minutesBefore(w.now, 40), confirmationStatus: 'POSTPONED', postponedUntil: minutesBefore(w.now, 5) });
    w.winback({ id: 'w-1', lostDaysAgo: 30 });
    w.switchWinbackPull(true);
    expect(await ids(w, 'a1', 4)).toEqual(['new-1', 'def-1', 'noans-1', 'w-1']);
  });

  it('OFF: the pool row is never returned by any bucket of the pull, however long it waits', async () => {
    const w = new World(['a1']);
    w.order({ id: 'new-1', createdAt: minutesBefore(w.now, 60) });
    w.winback({ id: 'w-1', lostDaysAgo: 30 });
    expect(await ids(w, 'a1', 2)).toEqual(['new-1', null]);
  });

  it('the shared queue and its count do not see a pool row (`claimableWhere`)', async () => {
    const w = new World(['a1']);
    w.winback({ id: 'w-1', lostDaysAgo: 30 });
    w.switchWinbackPull(true);
    const { readyToPullWhere, duePostponedWhere } = await import('@/lib/confirmation-queue');
    const counted = async (where: object) => (w.mem.client as unknown as { order: { count: (a: { where: object }) => Promise<number> } }).order.count({ where });
    expect(await counted({ ...readyToPullWhere(w.ids, 'a1', w.now), contactAttempts: { none: {} } })).toBe(0);
    expect(await counted(readyToPullWhere(w.ids, undefined, w.now))).toBe(0);
    expect(await counted(duePostponedWhere(w.ids, w.now))).toBe(0);
    expect(await counted({ id: 'w-1' })).toBe(1);
  });
});

describe('(iii) new vs old by the age of the loss, oldest first; a rule says «old only, 16–18»', () => {
  const seed = (w: World): void => {
    w.winback({ id: 'old-50', lostDaysAgo: 50 });
    w.winback({ id: 'new-3', lostDaysAgo: 3 });
    w.winback({ id: 'old-40', lostDaysAgo: 40 });
    w.winback({ id: 'new-5', lostDaysAgo: 5 });
  };

  it('with no rule: the oldest loss first, new and old alike', async () => {
    const w = new World(['a1']);
    seed(w);
    w.switchWinbackPull(true);
    expect(await ids(w, 'a1', 5)).toEqual(['old-50', 'old-40', 'new-5', 'new-3', null]);
    expect(w.line('old-50')).toMatchObject({ why: 'WINBACK_OLD' });
    expect(w.line('new-3')).toMatchObject({ why: 'WINBACK_NEW' });
  });

  it('«WINBACK_OLD only from 16 to 18»: inside the window only the old ones, oldest first; outside it today’s order; and it stops when the rule is switched off', async () => {
    const w = new World(['a1']);
    seed(w);
    w.switchWinbackPull(true);
    w.setEngine([rule('old-only', { when: between('16:00', '18:00'), then: [pullFrom(['WINBACK_OLD'])] })]);
    w.goto(at(17, 0));
    expect(await ids(w, 'a1', 3)).toEqual(['old-50', 'old-40', null]); // the new ones are not hers in this window
    expect(w.line('old-50')).toMatchObject({ why: 'WINBACK_OLD', engine: { bucket: 'WINBACK_OLD', rules: ['old-only'] } });
    w.goto(at(15, 0));
    expect((await w.pull(route, 'a1')).id).toBe('new-5'); // outside the window the new ones are hers again
    w.goto(at(17, 0));
    w.winback({ id: 'old-60', lostDaysAgo: 60 });
    w.switchRule('old-only', false);
    expect((await w.pull(route, 'a1')).id).toBe('new-3'); // the rule is off: today's order — the new win-back before the old
    w.switchRule('old-only', true);
    expect((await w.pull(route, 'a1')).id).toBe('old-60');
    w.switchEngine(false);
    w.winback({ id: 'old-70', lostDaysAgo: 70 });
    expect((await w.pull(route, 'a1')).id).toBe('old-70'); // the engine is off, the win-back pull still on: the plain pool pick, oldest loss first
    expect(w.line('old-70')?.engine).toBeUndefined();
  });

  it('the engine never deals a win-back bucket while the win-back pull is off, whatever a rule says', async () => {
    const w = new World(['a1']);
    seed(w);
    w.setEngine([rule('old-only', { then: [pullFrom(['WINBACK_OLD'])] })]);
    expect((await w.pull(route, 'a1')).status).toBe(404);
    w.switchWinbackPull(true);
    expect((await w.pull(route, 'a1')).id).toBe('old-50');
    w.switchWinbackPull(false);
    expect((await w.pull(route, 'a1')).status).toBe(404);
  });
});

describe('(iv) the refusals at pick time', () => {
  it.each([
    ['a customer closed for good', 'closed-for-good'],
    ['a customer with a live order of his own', 'live-order'],
    ['a row with an open issue', 'open-issue'],
    ['a row on somebody’s private list', 'private-list'],
    ['a row somebody holds', 'held'],
  ] as const)('%s is skipped — the next row is dealt, else none', async (_name, state) => {
    const w = new World(['a1']);
    w.winback({ id: 'refused', lostDaysAgo: 40, state });
    w.winback({ id: 'fine', lostDaysAgo: 20 });
    w.switchWinbackPull(true);
    expect(await ids(w, 'a1', 2)).toEqual(['fine', null]);
    expect(w.mem.row('order', 'refused').claimedById).toBe(state === 'private-list' || state === 'held' ? 'someone' : null);
  });

  it('a customer who cancelled twice is refused by the same verdict the offer asks', async () => {
    const w = new World(['a1']);
    w.winback({ id: 'twice', lostDaysAgo: 40, customer: 'c-twice' });
    w.mem.insert('order', { id: 'second-no', companyId: w.ids.companyId, storeId: w.ids.storeId, customerId: 'c-twice', orderNumber: 'N-second', createdAt: minutesBefore(w.now, 90 * 1440), confirmationStatus: 'REJECTED', rejectionReason: 'PRICE' });
    w.switchWinbackPull(true);
    expect((await w.pull(route, 'a1')).status).toBe(404);
  });
});

describe('(v) the hand limit still wins · (vi) one customer, one agent', () => {
  it('at the hand limit a win-back order is not handed; the row stays in the pool', async () => {
    const w = new World(['a1']);
    w.setHand(1);
    w.winback({ id: 'w-1', lostDaysAgo: 10 });
    w.winback({ id: 'w-2', lostDaysAgo: 9 });
    w.switchWinbackPull(true);
    expect((await w.pull(route, 'a1')).id).toBe('w-1');
    const second = await w.pull(route, 'a1');
    expect(second.id).toBeNull();
    expect(second.body.code ?? second.body.refusal?.code).not.toBe('QUEUE_EMPTY');
    expect(w.mem.row('order', 'w-2').claimedById).toBeNull();
  });

  it('a customer whose other order is in an agent’s hand gets no win-back order from anybody else — nor from her', async () => {
    const w = new World(['a1', 'a2']);
    w.winback({ id: 'wb-c1', lostDaysAgo: 20, customer: 'c-1' });
    w.mem.insert('order', { id: 'q-c1', companyId: w.ids.companyId, storeId: w.ids.storeId, customerId: 'c-1', orderNumber: 'N-q-c1', createdAt: minutesBefore(w.now, 10), totalAmount: 10, currency: 'JOD' });
    w.switchWinbackPull(true);
    expect((await w.pull(route, 'a1')).id).toBe('q-c1'); // the new queue first
    expect((await w.pull(route, 'a2')).id).toBeNull(); // his order is a1's: the win-back order waits
    expect((await w.pull(route, 'a1')).id).toBeNull();
    expect(w.mem.row('order', 'wb-c1').claimedById).toBeNull();
  });
});

describe('(vii) privacy: no customer in the sources that deal win-back', () => {
  it('the pool pick and the engine’s window read no name, phone or address', () => {
    const root = join(__dirname, '../../../..');
    for (const file of ['src/lib/winback-pool-pull.ts', 'src/lib/confirmation-center/rules-engine/pull.ts']) {
      const text = readFileSync(join(root, file), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
      expect(text, file).not.toMatch(/fullName|rawPhone|\bphone\b|\baddress\b|deliveryAddress/i);
    }
  });
});
