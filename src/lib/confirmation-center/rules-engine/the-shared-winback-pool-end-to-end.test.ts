import { World, at } from './pull-proof-world';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * RE2d PROOF — THE SHARED WIN-BACK POOL, END TO END. The REAL `winback-lists` job (real `winbackPolicy` → `winbackFlowOn` → `sharedPoolOn`, real `autoDropForStore`, real
 * `expireLists`, real `handToList`) and the REAL `POST /api/confirmation/pull` and switch door, over the replay's strict database in memory, the clock injected.
 * Stand-ins: the active-stores read, the takers' roster, the candidates' read, the quote, the audit sink — and the creator (`offerOne`, UNCHANGED in the repo), replaced by a
 * stub that leaves the row exactly as the creator does: NEW, unclaimed, `winbackListAt` set, `replacesOrderId` set.
 *
 *  (a) pool ON: the job raises orders into the pool, nobody holds a list, the NEW queue and its count are unchanged
 *  (b) the NEW queue empty → a girl's pull is handed the oldest pool row (needs `winback.pull`; with it OFF the pool waits and the door's GET says why)
 *  (c) 3 days and a full shift later the pool row is still there, unmoved; an OLD private list still drains into the pool
 *  (d) OFF (the default) → the private lists, exactly as today
 *  (e) switching OFF mid-way → the next tick is private again and no order already created is touched
 */
const seam = vi.hoisted(() => ({
  world: null as unknown as { ids: { companyId: string; storeId: string }; mem: { insert: (t: string, d: Record<string, unknown>) => Record<string, unknown> }; now: Date },
  candidates: [] as { orderId: string; orderNumber: string; customerId: string; currency: string; lines: { productId: string; quantity: number; freeQuantity: number }[]; oldCost: number; unitCost: number }[],
  audits: [] as { action: string; newData: unknown }[],
}));

vi.mock('@/lib/jobs/definitions/shared', () => ({
  activeStores: async () => [
    { id: seam.world.ids.storeId, companyId: seam.world.ids.companyId, countryId: 'k1', country: { minorUnit: 2, currencyCode: 'JOD', timezone: 'UTC', workHoursStart: '00:00', workHoursEnd: '23:59', weekendDays: [] } },
  ],
}));
vi.mock('@/lib/winback-takers', async (orig) => ({ ...(await orig<typeof import('@/lib/winback-takers')>()), winbackTakers: async () => [{ id: 'a1', name: 'x', listOpen: 0 }, { id: 'a2', name: 'y', listOpen: 0 }] }));
vi.mock('@/lib/winback-bulk', async (orig) => ({
  ...(await orig<typeof import('@/lib/winback-bulk')>()),
  readCandidates: async () => seam.candidates,
  customersWithALiveOrder: async () => new Set<string>(),
  bulkAgents: async () => [{ id: 'a1', name: 'x', listOpen: 0 }],
}));
vi.mock('@/lib/winback-quote', () => ({ offerQuoter: async () => () => ({ ok: true, price: 9, pieces: 1, oldPieces: 1 }) }));
vi.mock('@/lib/winback-customer', () => ({ customerWinbackVerdicts: async () => new Map() }));
vi.mock('@/lib/product-fixed-cost', () => ({ fixedCostsOf: async () => new Map() }));
vi.mock('@/lib/winback-rule', async () => ({ winbackRule: async () => (await import('@/lib/winback')).DEFAULT_WINBACK_RULE }));
vi.mock('@/lib/audit', () => ({ logAudit: async (a: { action: string; newData: unknown }) => void seam.audits.push(a) }));
vi.mock('@/lib/winback-creator', () => ({
  // The row as the creator leaves it: a new order replacing the cancelled one, NEW, nobody's, marked by `winbackListAt`.
  offerOne: async (ctx: { companyId: string; storeId: string }, a: { orderId: string }) => {
    const source = seam.candidates.find((c) => c.orderId === a.orderId)!;
    const w = seam.world;
    const id = `new-${a.orderId}`;
    w.mem.insert('order', {
      id, companyId: ctx.companyId, storeId: ctx.storeId, customerId: source.customerId, orderNumber: `N-${id}`, createdAt: w.now, replacesOrderId: a.orderId,
      winbackListAt: w.now, totalAmount: 9, currency: 'JOD', productId: 'p1', source: 'Manual',
      // Under the store's new rules the creator writes its terms on the row: it is priced already, and the pull deals it as it stands.
      winbackTerms: { v: 1, reason: null, returned: false, productId: 'p1', selected: null },
    });
    return { ok: true, body: { order: { id } } };
  },
}));

const rules = { afterDays: 3, reasons: [{ code: 'PRICE_TOO_HIGH', pricing: 'DISCOUNT' as const }], discounts: [] };
const DAY = 86_400_000;

let pullRoute: () => Promise<Response>;
let doorGet: () => Promise<Response>;
let job: typeof import('@/lib/jobs/definitions/winback-lists').winbackLists;
beforeAll(async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  pullRoute = (await import('@/app/api/confirmation/pull/route')).POST;
  doorGet = (await import('@/app/api/settings/confirmation-center/rules-engine/switch/route')).GET;
  job = (await import('@/lib/jobs/definitions/winback-lists')).winbackLists;
});
afterAll(() => vi.useRealTimers());
beforeEach(() => {
  seam.audits.length = 0;
  seam.candidates = [];
});

/** A world with the win-back rules acting; `pool` / `pull` are the switches under proof. */
function world(opts: { pool: boolean | null; pull?: boolean }): World {
  const w = new World(['a1', 'a2']);
  seam.world = w as never;
  w.mem.insert('country', { id: 'k1', orderPrefix: 'JO' });
  w.setCenter({ winback: rules });
  w.switchWinbackRules(true);
  if (opts.pool !== null) w.switchSharedPool(opts.pool);
  if (opts.pull !== undefined) w.switchWinbackPull(opts.pull);
  return w;
}

/** A cancelled order that has just reached its N days — a candidate for the auto-drop. */
function cancelled(w: World, n: number, lostDaysAgo: number): void {
  const id = `src-${n}`;
  const lostAt = new Date(w.now.getTime() - lostDaysAgo * DAY);
  w.mem.insert('customer', { id: `cu-${n}`, winbackNeverAt: null });
  w.mem.insert('order', { id, companyId: w.ids.companyId, storeId: w.ids.storeId, customerId: `cu-${n}`, orderNumber: `N-${id}`, createdAt: new Date(lostAt.getTime() - 3_600_000), confirmationStatus: 'CANCELLED', totalAmount: 10, currency: 'JOD' });
  w.mem.insert('orderStatusLog', { companyId: w.ids.companyId, orderId: id, statusType: 'CONFIRMATION', previousValue: 'NEW', newValue: 'CANCELLED', createdAt: lostAt });
  seam.candidates.push({ orderId: id, orderNumber: `N-${id}`, customerId: `cu-${n}`, currency: 'JOD', lines: [{ productId: 'p1', quantity: 1, freeQuantity: 0 }], oldCost: 5, unitCost: 5 });
}

const tick = (w: World) => job.run({ now: w.now } as never);
const row = (w: World, id: string) => w.mem.row('order', id) as Record<string, unknown>;
const held = (w: World, id: string) => row(w, id).winbackListUserId ?? null;
const snapshot = (w: World, ids: string[]) => JSON.stringify(ids.map((i) => ({ ...row(w, i) })));
const newQueueCount = async (w: World): Promise<number> => {
  const { readyToPullWhere } = await import('@/lib/confirmation-queue');
  return (w.mem.client as unknown as { order: { count: (a: { where: object }) => Promise<number> } }).order.count({ where: readyToPullWhere(w.ids, undefined, w.now) });
};

describe('(a) pool ON: the job raises into the pool — nobody’s list, the NEW queue unchanged', () => {
  it('two cancelled orders just past their N days: two pool rows, no list holder, no hand-over line, a «pool» audit line, the NEW count 0', async () => {
    const w = world({ pool: true, pull: true });
    cancelled(w, 1, 3);
    cancelled(w, 2, 4);
    const before = await newQueueCount(w);
    const result = await tick(w);
    expect(result.detail).toContain('نزل للاسترجاع 2');
    for (const id of ['new-src-1', 'new-src-2']) {
      expect(row(w, id)).toMatchObject({ confirmationStatus: 'NEW' });
      expect(row(w, id).claimedById ?? null).toBeNull();
      expect(held(w, id)).toBeNull();
      expect(row(w, id).winbackListAt).toBeTruthy();
    }
    expect(w.mem.rows('orderActivity').filter((r) => r.action === 'WINBACK_LISTED')).toEqual([]);
    expect(await newQueueCount(w)).toBe(before);
    expect(seam.audits.find((a) => a.action === 'WINBACK_AUTO_DROPPED')?.newData).toMatchObject({ made: 2, failed: 0, perAgent: {}, pool: true });
    expect(w.faults).toEqual([]);
  });

  it('a second tick raises nothing more (the candidates are already offered) and the pool is unchanged', async () => {
    const w = world({ pool: true, pull: true });
    cancelled(w, 1, 3);
    await tick(w);
    seam.candidates = [];
    const before = snapshot(w, ['new-src-1']);
    await tick(w);
    expect(snapshot(w, ['new-src-1'])).toBe(before);
  });
});

describe('(b) the NEW queue empty → a girl’s pull is handed the oldest pool row', () => {
  it('pull ON: the NEW order first, then the pool row of the OLDEST loss; the pool row is hers like any pulled order', async () => {
    const w = world({ pool: true, pull: true });
    cancelled(w, 1, 3);
    cancelled(w, 2, 5);
    await tick(w);
    w.order({ id: 'plain-new', createdAt: new Date(w.now.getTime() - 3_600_000) });
    expect((await w.pull(pullRoute, 'a1')).id).toBe('plain-new');
    const second = await w.pull(pullRoute, 'a1');
    expect(second.id).toBe('new-src-2');
    expect(w.line('new-src-2')).toMatchObject({ why: expect.stringMatching(/^WINBACK_/) });
    expect(row(w, 'new-src-2')).toMatchObject({ claimedById: 'a1', confirmationStatus: 'IN_PROGRESS' });
    expect((await w.pull(pullRoute, 'a2')).id).toBe('new-src-1');
    expect(w.faults).toEqual([]);
  });

  it('pull OFF: the pool only waits — nobody is handed anything — and the door’s GET says why, in Arabic', async () => {
    const w = world({ pool: true, pull: false });
    cancelled(w, 1, 3);
    await tick(w);
    const none = await w.pull(pullRoute, 'a1');
    expect(none.status).toBe(404);
    expect(row(w, 'new-src-1').claimedById ?? null).toBeNull();
    const got = await w.door(async () => doorGet(), 'PUT', {});
    const sw = got.body.rulesEngineSwitch as Record<string, unknown>;
    expect(sw).toMatchObject({ winbackPool: true, winbackPull: false });
    expect(String(sw.winbackPoolNoteAr)).toMatch(/[؀-ۿ]/);
    w.switchWinbackPull(true);
    expect((await w.pull(pullRoute, 'a1')).id).toBe('new-src-1');
  });
});

describe('(c) three days and a full shift later the pool row is still there', () => {
  it('no expiry, no move: unclaimed, unlisted, the same mark and version; and it is still pulled afterwards', async () => {
    const w = world({ pool: true, pull: true });
    cancelled(w, 1, 3);
    await tick(w);
    seam.candidates = [];
    const before = snapshot(w, ['new-src-1']);
    for (const days of [1, 3, 4, 8]) {
      w.goto(new Date(at(10).getTime() + days * DAY + 60_000 * (days + 31)));
      w.mem.row('company', w.ids.companyId); // the caches of the settings live thirty seconds: the clock has moved past them
      await tick(w);
    }
    expect(snapshot(w, ['new-src-1'])).toBe(before);
    expect(w.mem.rows('orderActivity').filter((r) => r.action === 'WINBACK_LIST_MOVED')).toEqual([]);
    expect((await w.pull(pullRoute, 'a1')).id).toBe('new-src-1');
    expect(w.faults).toEqual([]);
  });

  it('what is ALREADY on a private list when the switch flips ON keeps expiring into the pool at its three days — and nobody is moved person to person', async () => {
    const w = world({ pool: true, pull: true });
    const listed = new Date(w.now.getTime() - 1000);
    w.mem.insert('customer', { id: 'cu-old', winbackNeverAt: null });
    w.mem.insert('order', {
      id: 'old-list', companyId: w.ids.companyId, storeId: w.ids.storeId, customerId: 'cu-old', orderNumber: 'N-old-list', createdAt: listed, replacesOrderId: 'src-old', winbackListAt: listed,
      winbackListUserId: 'a1', winbackListSince: listed, claimedById: 'a1', claimedAt: listed, currentOwnerId: 'a1', confirmationStatus: 'NEW', totalAmount: 9, currency: 'JOD', productId: 'p1', source: 'Manual',
    });
    await tick(w);
    expect(held(w, 'old-list')).toBe('a1'); // not yet three days
    w.goto(new Date(w.now.getTime() + 3 * DAY + 60_000));
    await tick(w);
    expect(held(w, 'old-list')).toBeNull();
    expect(row(w, 'old-list').claimedById ?? null).toBeNull();
    expect(w.mem.rows('orderActivity').filter((r) => r.action === 'WINBACK_LIST_MOVED')).toEqual([]);
    expect(w.faults).toEqual([]);
  });
});

describe('(d) OFF (the default): the private lists, exactly as today', () => {
  it.each([['sharedPool OFF', false], ['the key absent', null]] as const)('%s: dealt evenly to the takers’ lists with the hand-over line, nothing left in the pool', async (_name, pool) => {
    const w = world({ pool });
    cancelled(w, 1, 3);
    cancelled(w, 2, 4);
    cancelled(w, 3, 4);
    await tick(w);
    const holders = ['new-src-1', 'new-src-2', 'new-src-3'].map((id) => held(w, id));
    expect(holders).toEqual(['a1', 'a2', 'a1']);
    expect(row(w, 'new-src-1').claimedById).toBe('a1');
    expect(w.mem.rows('orderActivity').filter((r) => r.action === 'WINBACK_LISTED')).toHaveLength(3);
    expect(seam.audits.find((a) => a.action === 'WINBACK_AUTO_DROPPED')?.newData).toEqual({ storeId: w.ids.storeId, afterDays: 3, made: 3, failed: 0, perAgent: { a1: 2, a2: 1 } });
    // and the pool the pull reads holds none of them
    expect((await w.pull(pullRoute, 'a2')).status).toBe(404);
    expect(w.faults).toEqual([]);
  });
});

describe('(e) switching OFF mid-way', () => {
  it('the very next tick is private again, and no order already created is touched', async () => {
    const w = world({ pool: true, pull: true });
    cancelled(w, 1, 3);
    await tick(w);
    const pooled = snapshot(w, ['new-src-1']);
    w.switchSharedPool(false);
    seam.candidates = [];
    cancelled(w, 2, 3);
    seam.candidates = seam.candidates.filter((c) => c.orderId === 'src-2');
    await tick(w);
    expect(held(w, 'new-src-2')).toBe('a1');
    expect(snapshot(w, ['new-src-1'])).toBe(pooled);
    expect(w.faults).toEqual([]);
  });

  it('NEGATIVE: turning the win-back RULES off ends pool mode too, though the key stays stored', async () => {
    const w = world({ pool: true, pull: true });
    w.switchWinbackRules(false);
    cancelled(w, 1, 3);
    await tick(w);
    expect(w.mem.rows('order').some((r) => r.id === 'new-src-1')).toBe(false); // the rules are off: nothing is raised at all
  });
});
