import { World, at, minutesBefore, pullFrom, rule } from './pull-proof-world';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { Selection } from './model';

/**
 * RE2a2 PROOF — THE FILTERS AND THE CONDITIONS. A rule's conditions about the ORDER (source, channel, product, offer, region, value, age, attempts, promised time,
 * status) filter the bucket it pulls from — in the database and then by the registry's own operators; its conditions about the AGENT, the QUEUE and the TIME decide
 * whether the rule fits her at all. Every operator the registry lists is proved on a field it is made for.
 */

let route: () => Promise<Response>;
beforeAll(async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  route = (await import('@/app/api/confirmation/pull/route')).POST;
});
afterAll(() => vi.useRealTimers());

const cond = (field: string, operator: string, value: string | number | boolean | (string | number)[]): Selection => ({ op: 'AND', items: [{ field, operator, value }] });

/** Four new orders, oldest first: a decoy `d0` that no filter below wants, then the three that differ in one thing each. */
function world(): World {
  const w = new World(['a1']);
  const make = (id: string, age: number, over: Parameters<World['order']>[0] extends infer T ? Partial<T> : never) => w.order({ id, createdAt: minutesBefore(w.now, age), ...over } as Parameters<World['order']>[0]);
  make('d0', 900, { source: 'Manual', productId: 'p-base', regionId: 'r-base', offerId: null, totalAmount: 10, channelKind: 'PHONE' });
  make('x1', 600, { source: 'Facebook', productId: 'p-x', regionId: 'r-north', offerId: 'off-1', totalAmount: 30, channelKind: 'FACEBOOK' });
  make('x2', 300, { source: 'TikTok', productId: 'p-y', regionId: 'r-south', offerId: 'off-2', totalAmount: 80, channelKind: 'TIKTOK' });
  make('x3', 20, { source: 'WhatsApp', productId: 'p-z', regionId: 'r-south', offerId: 'off-2', totalAmount: 400, channelKind: 'WHATSAPP' });
  return w;
}

/** What she is dealt, in order, until the filtered bucket is empty. */
async function dealtUnder(filter: Selection): Promise<string[]> {
  const w = world();
  w.setEngine([rule('f', { filters: filter, then: [pullFrom(['NEW'])] })]);
  const out: string[] = [];
  for (let i = 0; i < 6; i++) {
    const got = await w.pull(route, 'a1');
    if (!got.id) break;
    out.push(got.id);
  }
  expect(w.faults).toEqual([]);
  return out;
}

describe('the order’s own fields filter the bucket', () => {
  const table: [string, Selection, string[]][] = [
    ['source is', cond('order.source', 'is', 'TikTok'), ['x2']],
    ['source isNot (the others, a null source too)', cond('order.source', 'isNot', 'Manual'), ['x1', 'x2', 'x3']],
    ['source in', cond('order.source', 'in', ['Facebook', 'WhatsApp']), ['x1', 'x3']],
    ['source notIn', cond('order.source', 'notIn', ['Manual', 'TikTok']), ['x1', 'x3']],
    ['product is', cond('order.product', 'is', 'p-z'), ['x3']],
    ['product in', cond('order.product', 'in', ['p-x', 'p-y']), ['x1', 'x2']],
    ['offer is', cond('order.offer', 'is', 'off-2'), ['x2', 'x3']],
    ['offer isNot (an order with no offer is «not that offer»)', cond('order.offer', 'isNot', 'off-1'), ['d0', 'x2', 'x3']],
    ['region is', cond('order.region', 'is', 'r-south'), ['x2', 'x3']],
    ['region notIn', cond('order.region', 'notIn', ['r-south']), ['d0', 'x1']],
    ['channel kind is', cond('order.channelKind', 'is', 'FACEBOOK'), ['x1']],
    ['channel kind in', cond('order.channelKind', 'in', ['TIKTOK', 'WHATSAPP']), ['x2', 'x3']],
    ['channel kind isNot', cond('order.channelKind', 'isNot', 'PHONE'), ['x1', 'x2', 'x3']],
    ['value gt', cond('order.value', 'gt', 30), ['x2', 'x3']],
    ['value gte', cond('order.value', 'gte', 30), ['x1', 'x2', 'x3']],
    ['value lt', cond('order.value', 'lt', 30), ['d0']],
    ['value lte', cond('order.value', 'lte', 30), ['d0', 'x1']],
    ['value between', cond('order.value', 'between', [20, 100]), ['x1', 'x2']],
    ['age olderThan 400 minutes', cond('order.age', 'olderThan', 400), ['d0', 'x1']],
    ['age newerThan 60 minutes', cond('order.age', 'newerThan', 60), ['x3']],
    ['age gte 300 (a whole minute counts)', cond('order.age', 'gte', 300), ['d0', 'x1', 'x2']],
    ['age gt 300', cond('order.age', 'gt', 300), ['d0', 'x1']],
    ['age lt 300', cond('order.age', 'lt', 300), ['x3']],
    ['age lte 300', cond('order.age', 'lte', 300), ['x2', 'x3']],
    ['age between', cond('order.age', 'between', [100, 700]), ['x1', 'x2']],
    ['attempts is 0 (a new order)', cond('order.attempts', 'is', 0), ['d0', 'x1', 'x2', 'x3']],
    ['bucket is NEW', cond('order.bucket', 'is', 'NEW'), ['d0', 'x1', 'x2', 'x3']],
    ['status is NEW', cond('order.status', 'is', 'NEW'), ['d0', 'x1', 'x2', 'x3']],
  ];
  it.each(table)('%s', async (_name, filter, expected) => {
    expect(await dealtUnder(filter)).toEqual(expected);
  });

  it('AND and OR groups nest', async () => {
    const filter: Selection = {
      op: 'AND',
      items: [
        { op: 'OR', items: [{ field: 'order.source', operator: 'is', value: 'Facebook' }, { field: 'order.source', operator: 'is', value: 'WhatsApp' }] },
        { field: 'order.value', operator: 'gt', value: 100 },
      ],
    };
    expect(await dealtUnder(filter)).toEqual(['x3']);
  });

  it('the attempts and the promised time are read from the order, in the «no-answer» and «deferred» buckets', async () => {
    const w = new World(['a1']);
    w.order({ id: 'one-try', createdAt: minutesBefore(w.now, 500), confirmationStatus: 'NO_ANSWER', attempts: 1 });
    w.order({ id: 'three-tries', createdAt: minutesBefore(w.now, 400), confirmationStatus: 'NO_ANSWER', attempts: 3 });
    w.setEngine([rule('f', { filters: cond('order.attempts', 'gte', 2), then: [pullFrom(['NO_ANSWER_DUE'])] })]);
    expect((await w.pull(route, 'a1')).id).toBe('three-tries');
    expect((await w.pull(route, 'a1')).id).toBeNull();

    const p = new World(['a1']);
    p.order({ id: 'due-long-ago', createdAt: minutesBefore(p.now, 900), confirmationStatus: 'POSTPONED', postponedUntil: minutesBefore(p.now, 600) });
    p.order({ id: 'due-just-now', createdAt: minutesBefore(p.now, 800), confirmationStatus: 'POSTPONED', postponedUntil: minutesBefore(p.now, 5) });
    p.setEngine([rule('f', { filters: cond('order.promisedIn', 'gt', -60), then: [pullFrom(['DEFERRED_DUE'])] })]);
    expect((await p.pull(route, 'a1')).id).toBe('due-just-now'); // promised less than an hour ago
    expect((await p.pull(route, 'a1')).id).toBeNull();
  });

  it('a filter nobody satisfies leaves nothing for her (nothing falls through) — and the rule off gives today’s order', async () => {
    const w = world();
    w.setEngine([rule('f', { filters: cond('order.source', 'is', 'Nowhere'), then: [pullFrom(['NEW'])] })]);
    expect((await w.pull(route, 'a1')).id).toBeNull();
    w.switchRule('f', false);
    expect((await w.pull(route, 'a1')).id).toBe('d0');
  });

  it('a filter and an ordering piece together: the window is filtered first, then ordered', async () => {
    const w = world();
    w.setEngine([
      rule('f', { filters: cond('order.value', 'gte', 30), then: [pullFrom(['NEW'], { none: false, pieces: [{ piece: 'NEWEST', on: true, params: {} }] })] }),
    ]);
    expect((await w.pull(route, 'a1')).id).toBe('x3');
  });
});

describe('conditions about her, the queue and the time decide whether the rule fits', () => {
  /** A rule that, when it fits, pulls ONLY «no-answer»; the base pulls «new» first. */
  const fitting = (id: string, filters: Selection) => rule(id, { filters, then: [pullFrom(['NO_ANSWER_DUE'])] });
  const seeded = (start = at(10)): World => {
    const w = new World(['a1', 'a2'], start);
    w.order({ id: 'new-1', createdAt: minutesBefore(w.now, 600) });
    w.order({ id: 'new-2', createdAt: minutesBefore(w.now, 590) });
    w.order({ id: 'retry-1', createdAt: minutesBefore(w.now, 700), confirmationStatus: 'NO_ANSWER', attempts: 1 });
    return w;
  };
  const fits = async (w: World, agent = 'a1'): Promise<boolean> => (await w.pull(route, agent)).id === 'retry-1';

  it.each<[string, Selection, boolean]>([
    ['the hour is 10', cond('time.hour', 'is', 10), true],
    ['the hour is 11', cond('time.hour', 'is', 11), false],
    ['the hour between 9 and 12', cond('time.hour', 'between', [9, 12]), true],
    ['the weekday is Tuesday (2)', cond('time.weekday', 'is', 2), true],
    ['the weekday is Friday (5)', cond('time.weekday', 'is', 5), false],
    ['the date is today', cond('time.date', 'is', '2026-12-01'), true],
    ['the date is another day', cond('time.date', 'is', '2026-12-02'), false],
    ['she is on shift', cond('agent.inShift', 'is', true), true],
    ['she holds nothing (inHand 0)', cond('agent.inHand', 'is', 0), true],
    ['she holds three or more', cond('agent.inHand', 'gte', 3), false],
    ['she finished none of «new» today', cond('agent.doneToday.NEW', 'is', 0), true],
    ['she finished one of «new» today', cond('agent.doneToday.NEW', 'gte', 1), false],
    ['she finished none of «deferred» today', cond('agent.doneToday.DEFERRED_DUE', 'is', 0), true],
    ['she finished none of «no-answer» today', cond('agent.doneToday.NO_ANSWER_DUE', 'is', 0), true],
    ['no deferred order waits', cond('queue.count.DEFERRED_DUE', 'is', 0), true],
    ['the oldest no-answer waits over 600 minutes', cond('queue.oldest.NO_ANSWER_DUE', 'gt', 600), true],
    ['a deferred order’s oldest age is 0 when none waits', cond('queue.oldest.DEFERRED_DUE', 'is', 0), true],
    ['two new orders wait', cond('queue.count.NEW', 'is', 2), true],
    ['five new orders wait', cond('queue.count.NEW', 'gte', 5), false],
    ['one no-answer order waits', cond('queue.count.NO_ANSWER_DUE', 'is', 1), true],
    ['the oldest new waits over 500 minutes', cond('queue.oldest.NEW', 'gt', 500), true],
    ['the oldest new waits over 700 minutes', cond('queue.oldest.NEW', 'gt', 700), false],
  ])('%s', async (_name, filters, shouldFit) => {
    const w = seeded();
    w.setEngine([fitting('c', filters)]);
    expect(await fits(w)).toBe(shouldFit);
    expect(w.faults).toEqual([]);
  });

  it('her role: the rule fits whoever holds the role it names', async () => {
    const w = seeded();
    w.mem.insert('confirmationJobRole', { id: 'role-a', companyId: w.ids.companyId, storeId: w.ids.storeId, name: 'ألف', isActive: true });
    w.mem.insert('confirmationJobRoleMember', { companyId: w.ids.companyId, roleId: 'role-a', jobRoleId: 'role-a', userId: 'a1' });
    w.setEngine([fitting('c', cond('agent.role', 'is', 'role-a'))]);
    expect(await fits(w, 'a2')).toBe(false); // holds no role: not fitting
    expect(await fits(w, 'a1')).toBe(true);
  });

  it('the rule off, or the engine off: the condition changes nothing', async () => {
    const w = seeded();
    w.setEngine([fitting('c', cond('time.hour', 'is', 10))]);
    w.switchEngine(false);
    expect(await fits(w)).toBe(false);
  });
});
