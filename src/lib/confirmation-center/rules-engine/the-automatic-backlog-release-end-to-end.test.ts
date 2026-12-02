import { World, at } from './pull-proof-world';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * RE2e PROOF — THE AUTOMATIC BACKLOG RELEASE, END TO END. The REAL `winback-lists` job (real `winbackPolicy` → `winbackFlowOn` → `backlogReleaseOf`, real `releaseBacklogForStore`, real
 * day ledger over the audit table of the replay's strict in-memory database, real `planBulk`, real `handToList`, real `sharedPoolOn`) and the REAL `POST /api/confirmation/pull`, the clock
 * injected (the same `Date` the job's `now` and the switches read). Stand-ins, as in the RE2d proof: the active-stores read (its timezone is the test's), the takers' roster, the
 * candidates' READ (it serves the ready view oldest-first when asked to and records how it was asked), the customer verdicts, the live-order read, the quote, the audit sink
 * (it writes the audit table) — and the creator (`offerOne`, UNCHANGED in the repo), replaced by a stub that leaves the row exactly as the creator does.
 *
 *  (a) before HH:mm nothing; at HH:mm ≤ max, oldest first, one per customer, every refusal intact, the whole ready view (no N-days window)
 *  (b) a second tick the same local day releases nothing; the next local day releases the next batch
 *  (c) never more than max a day across many ticks
 *  (d) switch OFF (or absent) ⇒ no release at all
 *  (e) OFF mid-way stops on the next tick and touches no created order
 *  (f) pool ON ⇒ rows in the pool and a pull with `winback.pull` ON hands one to a girl; pool OFF ⇒ the private lists
 *  (g) the store's own clock: a zone ahead of and behind the server, and a DST day
 *  (h) a failure mid-run releases only what it finished, and the next tick completes it without a double
 */
type Cand = { orderId: string; orderNumber: string; customerId: string; currency: string; lines: { productId: string; quantity: number; freeQuantity: number }[]; oldCost: number; unitCost: number; createdAt: Date };
const seam = vi.hoisted(() => ({
  world: null as unknown as { ids: { companyId: string; storeId: string }; mem: { insert: (t: string, d: Record<string, unknown>) => Record<string, unknown>; rows: (t: string) => Record<string, unknown>[] }; now: Date },
  tz: 'Asia/Amman',
  ready: [] as unknown[],
  reads: [] as { order: string; where: unknown }[],
  ineligible: new Set<string>(),
  live: new Set<string>(),
  noOffer: new Set<string>(),
  failOnce: new Set<string>(),
}));

vi.mock('@/lib/jobs/definitions/shared', () => ({
  activeStores: async () => [
    { id: seam.world.ids.storeId, companyId: seam.world.ids.companyId, countryId: 'k1', country: { minorUnit: 2, currencyCode: 'JOD', timezone: seam.tz, workHoursStart: '00:00', workHoursEnd: '23:59', weekendDays: [] } },
  ],
}));
vi.mock('@/lib/winback-takers', async (orig) => ({ ...(await orig<typeof import('@/lib/winback-takers')>()), winbackTakers: async () => [{ id: 'a1', name: 'x', listOpen: 0 }, { id: 'a2', name: 'y', listOpen: 0 }] }));
vi.mock('@/lib/winback-bulk', async (orig) => ({
  ...(await orig<typeof import('@/lib/winback-bulk')>()),
  // The auto-drop's own window read (newest first) is not what this proof is about: it finds nothing. The release asks «oldest» and gets the ready view minus what is already raised.
  readCandidates: async (where: unknown, _take: number, order: string = 'newest') => {
    seam.reads.push({ order, where });
    if (order !== 'oldest') return [];
    const done = new Set(seam.world.mem.rows('order').map((r) => r.replacesOrderId as string | null));
    return (seam.ready as Cand[]).filter((c) => !done.has(c.orderId)).sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
  },
  customersWithALiveOrder: async (_s: unknown, ids: string[], except: readonly string[] = []) => {
    const mine = new Set(ids);
    const raised = seam.world.mem.rows('order').filter((r) => r.replacesOrderId && mine.has(r.customerId as string) && !except.includes(r.id as string)).map((r) => r.customerId as string);
    return new Set([...ids.filter((i) => seam.live.has(i)), ...raised]);
  },
  bulkAgents: async () => [{ id: 'a1', name: 'x', listOpen: 0 }],
}));
vi.mock('@/lib/winback-quote', () => ({ offerQuoter: async () => (c: { customerId: string }) => (seam.noOffer.has(c.customerId) ? { ok: false, code: 'NO_WINBACK_OFFER' } : { ok: true, price: 9, pieces: 1, oldPieces: 1 }) }));
vi.mock('@/lib/winback-customer', () => ({ customerWinbackVerdicts: async () => new Map([...seam.ineligible].map((id) => [id, { eligible: false, code: 'CUSTOMER_CANCELLED_TWICE', reason: 'x' }])) }));
vi.mock('@/lib/product-fixed-cost', () => ({ fixedCostsOf: async () => new Map() }));
vi.mock('@/lib/winback-rule', async () => ({ winbackRule: async () => (await import('@/lib/winback')).DEFAULT_WINBACK_RULE }));
vi.mock('@/lib/audit', () => ({
  logAudit: async (a: { companyId: string; userId?: string | null; action: string; entity: string; entityId: string; newData?: unknown }) => {
    seam.world.mem.insert('auditLog', { id: `au-${Math.random()}`, companyId: a.companyId, userId: a.userId ?? null, action: a.action, entity: a.entity, entityId: a.entityId, previousData: null, newData: JSON.stringify(a.newData ?? null), createdAt: seam.world.now });
  },
}));
vi.mock('@/lib/winback-creator', () => ({
  // The row as the creator leaves it: a new order replacing the cancelled one, NEW, nobody's, marked by `winbackListAt`.
  offerOne: async (ctx: { companyId: string; storeId: string }, a: { orderId: string }) => {
    if (seam.failOnce.delete(a.orderId)) throw Object.assign(new Error('connection lost'), { code: 'P1001' });
    const source = (seam.ready as Cand[]).find((c) => c.orderId === a.orderId)!;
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
const MIN = 60_000;
const TIME = '09:00';
/** 09:00 in Amman (+03) is 06:00Z. */
const AMMAN_NINE = (day: number, minute = 0): Date => at(6, minute, day);

let pullRoute: () => Promise<Response>;
let job: typeof import('@/lib/jobs/definitions/winback-lists').winbackLists;
beforeAll(async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  pullRoute = (await import('@/app/api/confirmation/pull/route')).POST;
  job = (await import('@/lib/jobs/definitions/winback-lists')).winbackLists;
});
afterAll(() => vi.useRealTimers());
beforeEach(() => {
  seam.tz = 'Asia/Amman';
  seam.ready = [];
  seam.reads = [];
  seam.ineligible.clear();
  seam.live.clear();
  seam.noOffer.clear();
  seam.failOnce.clear();
});

/** A world with the win-back rules acting; `release` / `pool` / `pull` are the switches under proof. */
function world(opts: { release: { enabled: boolean; time: string; max: number } | null; pool?: boolean | null; pull?: boolean }): World {
  const w = new World(['a1', 'a2'], at(1));
  seam.world = w as never;
  w.mem.insert('country', { id: 'k1', orderPrefix: 'JO' });
  w.setCenter({ winback: rules });
  w.switchWinbackRules(true);
  if (opts.pool !== undefined && opts.pool !== null) w.switchSharedPool(opts.pool);
  if (opts.pull !== undefined) w.switchWinbackPull(opts.pull);
  if (opts.release) w.switchRelease(opts.release);
  return w;
}

/** An old cancelled order, `n` — the lower the number, the OLDER. Each has its own customer unless said. */
function cancelled(n: number, customer = `cu-${n}`): void {
  const w = seam.world;
  w.mem.insert('customer', { id: customer, winbackNeverAt: null });
  seam.ready.push({
    orderId: `src-${n}`, orderNumber: `N-src-${n}`, customerId: customer, currency: 'JOD', lines: [{ productId: 'p1', quantity: 1, freeQuantity: 0 }], oldCost: 5, unitCost: 5,
    createdAt: new Date(Date.UTC(2026, 8, 1) + n * DAY),
  });
}
const backlog = (count: number, from = 1): void => {
  for (let n = from; n < from + count; n++) cancelled(n);
};

const tick = (w: World, when: Date) => {
  w.goto(when);
  return job.run({ now: w.now } as never);
};
const raisedIds = (w: World): string[] => w.mem.rows('order').filter((r) => r.replacesOrderId).map((r) => String(r.replacesOrderId));
const row = (w: World, id: string) => w.mem.row('order', id) as Record<string, unknown>;
const held = (w: World, id: string) => row(w, id).winbackListUserId ?? null;
const snapshot = (w: World, ids: string[]) => JSON.stringify(ids.map((i) => ({ ...row(w, i) })));
const lines = (w: World) => w.mem.rows('auditLog').filter((r) => r.action === 'WINBACK_BACKLOG_RELEASED').map((r) => JSON.parse(String(r.newData)) as Record<string, unknown>);

describe('(a) before the time nothing; at the time up to max, oldest first, one per customer, every refusal intact', () => {
  it('9 old cancellations, max 3: before 09:00 local nothing; at 09:00 the three OLDEST that may be offered, over the whole ready view', async () => {
    const w = world({ release: { enabled: true, time: TIME, max: 3 }, pool: true });
    cancelled(1, 'cu-closed'); // closed for good / said no twice
    cancelled(2, 'cu-live'); // has a live order
    cancelled(3, 'cu-never'); // outside the rules / a never-reason: the quote refuses
    cancelled(4);
    cancelled(5, 'cu-4'); // the same customer as 4: one per customer
    cancelled(6);
    cancelled(7);
    cancelled(8);
    cancelled(9);
    seam.ineligible.add('cu-closed');
    seam.live.add('cu-live');
    seam.noOffer.add('cu-never');

    const early = await tick(w, at(5, 59));
    expect(early.detail).toBe('ما في شي');
    expect(raisedIds(w)).toEqual([]);
    expect(seam.reads.filter((r) => r.order === 'oldest')).toEqual([]);

    const result = await tick(w, AMMAN_NINE(1));
    expect(result.detail).toContain('نزل من المتراكم 3');
    expect(raisedIds(w)).toEqual(['src-4', 'src-6', 'src-7']);
    for (const id of ['new-src-4', 'new-src-6', 'new-src-7']) {
      expect(row(w, id)).toMatchObject({ confirmationStatus: 'NEW' });
      expect(row(w, id).claimedById ?? null).toBeNull();
    }
    // the WHOLE ready view: no «dropped since» window in what was asked
    const asked = seam.reads.find((r) => r.order === 'oldest')!;
    expect(JSON.stringify(asked.where)).not.toContain(new Date(AMMAN_NINE(1).getTime() - 5 * DAY).toISOString());
    expect(lines(w)).toEqual([expect.objectContaining({ localDate: '2026-12-01', released: 3, remainingForToday: 0, failed: 0, drained: false, pool: true })]);
    expect(Object.keys(lines(w)[0]).sort()).toEqual(['cancelledSeen', 'drained', 'failed', 'localDate', 'pool', 'released', 'remainingForToday']);
    expect(w.faults).toEqual([]);
  });
});

describe('(b)(c) the day’s amount across ticks and days', () => {
  it('the same local day: every later tick releases nothing; the NEXT local day releases the next batch; never more than max a day', async () => {
    const w = world({ release: { enabled: true, time: TIME, max: 3 }, pool: true });
    backlog(12);
    await tick(w, AMMAN_NINE(1));
    expect(raisedIds(w)).toHaveLength(3);
    const reads = seam.reads.filter((r) => r.order === 'oldest').length;
    for (let m = 15; m <= 14 * 60; m += 15) await tick(w, AMMAN_NINE(1, m)); // every 15 minutes until 23:00 local
    expect(raisedIds(w)).toHaveLength(3);
    expect(seam.reads.filter((r) => r.order === 'oldest').length).toBe(reads); // nothing was even read: the ledger said the day is done

    await tick(w, AMMAN_NINE(2));
    expect(raisedIds(w)).toEqual(['src-1', 'src-2', 'src-3', 'src-4', 'src-5', 'src-6']);
    for (let m = 15; m <= 8 * 60; m += 15) await tick(w, AMMAN_NINE(2, m));
    expect(raisedIds(w)).toHaveLength(6);
    expect(lines(w).map((l) => [l.localDate, l.released])).toEqual([['2026-12-01', 3], ['2026-12-02', 3]]);
    expect(w.faults).toEqual([]);
  });

  it('a max above one run’s clamp (200) is spread over the day’s ticks and totals EXACTLY max', async () => {
    const w = world({ release: { enabled: true, time: TIME, max: 260 }, pool: true });
    backlog(400);
    for (let m = 0; m <= 8 * 60; m += 15) await tick(w, AMMAN_NINE(1, m));
    expect(raisedIds(w)).toHaveLength(260);
    expect(lines(w).map((l) => l.released)).toEqual([200, 60]);
    expect(w.faults).toEqual([]);
  });

  it('the backlog runs out before max: the day is marked drained and not rescanned every tick', async () => {
    const w = world({ release: { enabled: true, time: TIME, max: 50 }, pool: true });
    backlog(2);
    await tick(w, AMMAN_NINE(1));
    await tick(w, AMMAN_NINE(1, 15));
    const second = seam.reads.filter((r) => r.order === 'oldest').length;
    await tick(w, AMMAN_NINE(1, 30));
    expect(raisedIds(w)).toHaveLength(2);
    expect(seam.reads.filter((r) => r.order === 'oldest').length).toBe(second);
    expect(lines(w).at(-1)).toMatchObject({ drained: true, released: 0 });
  });
});

describe('(d) switch OFF — or never set: no release at all', () => {
  it.each([['the key absent', null], ['enabled false', { enabled: false, time: TIME, max: 10 }]] as const)('%s: a tick in the middle of the day raises nothing and writes nothing', async (_n, release) => {
    const w = world({ release, pool: true });
    backlog(5);
    const result = await tick(w, AMMAN_NINE(1, 120));
    expect(result.detail).toBe('ما في شي');
    expect(raisedIds(w)).toEqual([]);
    expect(lines(w)).toEqual([]);
    expect(seam.reads.filter((r) => r.order === 'oldest')).toEqual([]);
  });

  it('NEGATIVE: the key ON but the win-back RULES off → nothing is raised at all', async () => {
    const w = world({ release: { enabled: true, time: TIME, max: 10 }, pool: true });
    w.switchWinbackRules(false);
    backlog(5);
    await tick(w, AMMAN_NINE(1, 120));
    expect(raisedIds(w)).toEqual([]);
  });
});

describe('(e) OFF mid-way', () => {
  it('stops on the next tick and no order already created is touched', async () => {
    const w = world({ release: { enabled: true, time: TIME, max: 2 }, pool: true });
    backlog(10);
    await tick(w, AMMAN_NINE(1));
    const made = raisedIds(w).map((s) => `new-${s}`);
    const before = snapshot(w, made);
    w.switchRelease({ enabled: false, time: TIME, max: 2 });
    await tick(w, AMMAN_NINE(2));
    await tick(w, AMMAN_NINE(3));
    expect(raisedIds(w)).toHaveLength(2);
    expect(snapshot(w, made)).toBe(before);
  });
});

describe('(f) the destination: the pool (and the real pull) or the private lists', () => {
  it('pool ON: nobody’s rows, no hand-over line; a pull with `winback.pull` ON hands the OLDEST to a girl, the next to the other', async () => {
    const w = world({ release: { enabled: true, time: TIME, max: 3 }, pool: true, pull: true });
    backlog(5);
    await tick(w, AMMAN_NINE(1));
    for (const id of raisedIds(w)) {
      expect(held(w, `new-${id}`)).toBeNull();
      expect(row(w, `new-${id}`).winbackListAt).toBeTruthy();
    }
    expect(w.mem.rows('orderActivity').filter((r) => r.action === 'WINBACK_LISTED')).toEqual([]);
    w.goto(new Date(w.now.getTime() + 31 * MIN));
    const first = await w.pull(pullRoute, 'a1');
    expect(first.id).toBe('new-src-1');
    expect(row(w, 'new-src-1')).toMatchObject({ claimedById: 'a1', confirmationStatus: 'IN_PROGRESS' });
    expect((await w.pull(pullRoute, 'a2')).id).toBe('new-src-2');
    expect(w.faults).toEqual([]);
  });

  it('pool OFF: dealt evenly to the takers’ private lists, with the hand-over line, nothing in the pool', async () => {
    const w = world({ release: { enabled: true, time: TIME, max: 3 }, pool: false, pull: true });
    backlog(5);
    await tick(w, AMMAN_NINE(1));
    expect(['new-src-1', 'new-src-2', 'new-src-3'].map((id) => held(w, id))).toEqual(['a1', 'a2', 'a1']);
    expect(w.mem.rows('orderActivity').filter((r) => r.action === 'WINBACK_LISTED')).toHaveLength(3);
    expect(lines(w)[0]).toMatchObject({ released: 3, pool: false });
    // The same button hands her what is on HER list (the owner, 2/12), and never a colleague's.
    expect((await w.pull(pullRoute, 'a2')).id).toBe('new-src-2');
    expect((await w.pull(pullRoute, 'a2')).status).toBe(404);
    expect(row(w, 'new-src-1')).toMatchObject({ claimedById: 'a1', winbackListUserId: 'a1' });
    expect(w.faults).toEqual([]);
  });
});

describe('(g) the store’s own clock', () => {
  it('a zone AHEAD of the server clock (Tokyo): 20:00Z is 05:00 on ITS next day — nothing; at its 09:00 (00:00Z) it releases, dated its own day', async () => {
    seam.tz = 'Asia/Tokyo';
    const w = world({ release: { enabled: true, time: TIME, max: 5 }, pool: true });
    backlog(3);
    await tick(w, at(20, 0, 1));
    expect(raisedIds(w)).toEqual([]);
    await tick(w, at(0, 0, 2));
    expect(raisedIds(w)).toHaveLength(3);
    expect(lines(w)[0]?.localDate).toBe('2026-12-02');
  });

  it('a zone BEHIND the server clock (Honolulu): 20:00Z is already 10:00 on the 1st — it releases, dated the 1st; the same instant in Tokyo had released nothing', async () => {
    seam.tz = 'Pacific/Honolulu';
    const w = world({ release: { enabled: true, time: TIME, max: 5 }, pool: true });
    backlog(3);
    await tick(w, at(20, 0, 1));
    expect(raisedIds(w)).toHaveLength(3);
    expect(lines(w)[0]?.localDate).toBe('2026-12-01');
    await tick(w, at(23, 0, 1));
    expect(raisedIds(w)).toHaveLength(3);
  });

  it('a DST spring-forward day (02:30 does not exist in New York): one release at the first local moment after it, and no second', async () => {
    seam.tz = 'America/New_York';
    const w = world({ release: { enabled: true, time: '02:30', max: 2 }, pool: true });
    backlog(6);
    await tick(w, new Date('2027-03-14T06:59:00Z')); // 01:59 EST
    expect(raisedIds(w)).toEqual([]);
    await tick(w, new Date('2027-03-14T07:00:00Z')); // 03:00 EDT
    expect(raisedIds(w)).toHaveLength(2);
    await tick(w, new Date('2027-03-14T07:15:00Z'));
    await tick(w, new Date('2027-03-14T20:00:00Z'));
    expect(raisedIds(w)).toHaveLength(2);
    expect(lines(w)[0]?.localDate).toBe('2027-03-14');
    await tick(w, new Date('2027-03-15T07:00:00Z')); // next local day, 03:00 EDT
    expect(raisedIds(w)).toHaveLength(4);
  });

  it('a DST fall-back day (01:15 happens twice): the repeated hour releases nothing more', async () => {
    seam.tz = 'America/New_York';
    const w = world({ release: { enabled: true, time: '01:15', max: 2 }, pool: true });
    backlog(6);
    await tick(w, new Date('2027-11-07T05:20:00Z')); // 01:20 EDT
    expect(raisedIds(w)).toHaveLength(2);
    await tick(w, new Date('2027-11-07T06:20:00Z')); // 01:20 EST, the same local day
    expect(raisedIds(w)).toHaveLength(2);
  });
});

describe('(h) a failure mid-run, and the retry', () => {
  it('one order fails: only the finished ones are counted; the next tick takes the failed one and no order is doubled', async () => {
    const w = world({ release: { enabled: true, time: TIME, max: 4 }, pool: true });
    backlog(8);
    seam.failOnce.add('src-2');
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await tick(w, AMMAN_NINE(1));
    quiet.mockRestore();
    expect(raisedIds(w)).toEqual(['src-1', 'src-3', 'src-4']);
    expect(lines(w)).toEqual([expect.objectContaining({ released: 3, failed: 1, remainingForToday: 1 })]);
    await tick(w, AMMAN_NINE(1, 15));
    expect(raisedIds(w).sort()).toEqual(['src-1', 'src-2', 'src-3', 'src-4']);
    expect(new Set(raisedIds(w)).size).toBe(raisedIds(w).length);
    await tick(w, AMMAN_NINE(1, 30));
    expect(raisedIds(w)).toHaveLength(4);
    expect(lines(w).map((l) => l.released)).toEqual([3, 1]);
    expect(w.faults).toEqual([]);
  });

  it('a creator refusal for a manager’s race (an order that already replaces the cancelled one) is not raised twice', async () => {
    const w = world({ release: { enabled: true, time: TIME, max: 5 }, pool: true });
    backlog(3);
    w.mem.insert('order', { id: 'by-hand', companyId: w.ids.companyId, storeId: w.ids.storeId, customerId: 'cu-1', orderNumber: 'N-by-hand', createdAt: w.now, replacesOrderId: 'src-1', winbackListAt: w.now, confirmationStatus: 'NEW', totalAmount: 9, currency: 'JOD', productId: 'p1', source: 'Manual' });
    await tick(w, AMMAN_NINE(1));
    expect(raisedIds(w).filter((id) => id === 'src-1')).toHaveLength(1);
    expect(raisedIds(w)).toHaveLength(3);
  });
});
