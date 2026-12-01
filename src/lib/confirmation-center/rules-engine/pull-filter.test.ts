import { describe, expect, it } from 'vitest';
import { memoryDb, type Row } from '../replay/memory-db';
import type { Condition, Selection } from './model';
import { relaxedWhere } from './pull-filter';
import type { OrderFacts } from './registry';
import { matches } from './resolve';

/**
 * The database filter is a SUPERSET of the registry's own judgement: over thousands of random orders and random filters (seeded, so a failure replays), every order
 * `matches()` accepts also passes `relaxedWhere` — read here by the strict database in memory. The pull reads the superset and then asks `matches()` itself.
 */

const mulberry32 = (seed: number) => {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

const NOW = new Date('2026-12-01T12:00:00Z');
const SOURCES = ['Manual', 'Facebook', 'TikTok', 'WhatsApp'];
const PRODUCTS = ['p1', 'p2', 'p3'];
const KINDS = ['PHONE', 'FACEBOOK', 'TIKTOK'];

interface Spec {
  id: string;
  ageMinutes: number;
  source: string;
  productId: string;
  offerId: string | null;
  regionId: string | null;
  value: number;
  kind: string | null;
  status: string;
}

const factsOf = (s: Spec): OrderFacts => ({
  bucket: 'NEW', confirmationStatus: s.status, ageMinutes: s.ageMinutes, source: s.source, channelKind: s.kind, productId: s.productId, offerId: s.offerId, cancelReason: null, regionId: s.regionId,
  attempts: 0, lastOutcome: null, promisedInMinutes: null, value: s.value, currency: 'JOD',
});

async function check(seed: number): Promise<void> {
  const next = mulberry32(seed);
  const int = (n: number) => Math.floor(next() * n);
  const pick = <T,>(xs: readonly T[]): T => xs[int(xs.length)];
  const mem = memoryDb();
  const specs: Spec[] = Array.from({ length: 40 }, (_, i) => ({
    id: `o${i}`, ageMinutes: int(1500), source: pick(SOURCES), productId: pick(PRODUCTS), offerId: next() < 0.4 ? null : pick(['f1', 'f2']), regionId: next() < 0.3 ? null : pick(['r1', 'r2']),
    value: int(500) / 2, kind: next() < 0.2 ? null : pick(KINDS), status: pick(['NEW', 'NO_ANSWER']),
  }));
  const channels = new Map(KINDS.map((k) => [k, mem.insert('orderChannel', { kind: k }).id]));
  for (const s of specs) {
    mem.insert('order', {
      id: s.id, companyId: 'c', storeId: 's', createdAt: new Date(NOW.getTime() - s.ageMinutes * 60_000), source: s.source, productId: s.productId, offerId: s.offerId, regionId: s.regionId,
      totalAmount: s.value, confirmationStatus: s.status, channelId: s.kind ? channels.get(s.kind) : null,
    });
  }
  const condition = (): Condition => {
    switch (int(6)) {
      case 0: return { field: 'order.source', operator: pick(['is', 'isNot']), value: pick(SOURCES) };
      case 1: return { field: 'order.source', operator: pick(['in', 'notIn']), value: [pick(SOURCES), pick(SOURCES)] };
      case 2: return { field: pick(['order.product', 'order.offer', 'order.region']), operator: pick(['is', 'isNot']), value: pick(['p1', 'f1', 'r1', 'r2']) };
      case 3: return { field: 'order.value', operator: pick(['gt', 'gte', 'lt', 'lte']), value: int(250) };
      case 4: return { field: 'order.age', operator: pick(['gt', 'gte', 'lt', 'lte', 'olderThan', 'newerThan']), value: int(1500) };
      default: return int(2) === 0 ? { field: 'order.channelKind', operator: pick(['is', 'isNot']), value: pick(KINDS) } : { field: 'order.age', operator: 'between', value: [int(700), 700 + int(800)] };
    }
  };
  const selection = (depth: number): Selection => ({ op: pick(['AND', 'OR'] as const), items: Array.from({ length: 1 + int(3) }, () => (depth < 2 && next() < 0.3 ? selection(depth + 1) : condition())) });
  for (let round = 0; round < 1000; round++) {
    const filter = selection(0);
    const where = relaxedWhere(filter, NOW);
    const rows = (await (mem.client.order as { findMany: (a: object) => Promise<Row[]> }).findMany({ where: where ?? {}, select: { id: true } })) as Row[];
    const sql = new Set(rows.map((r) => r.id));
    for (const s of specs) {
      if (matches(filter, { order: factsOf(s) })) expect(sql.has(s.id), `seed ${seed} round ${round}: ${JSON.stringify(filter)} lost ${s.id}`).toBe(true);
    }
  }
}

describe('relaxedWhere never answers less than the registry', () => {
  it('is a superset of matches() for 8 seeds × 1000 random filters over 40 random orders', async () => {
    for (let seed = 1; seed <= 8; seed++) await check(seed);
  });

  it('narrows what it can: a source and a value condition are in the query, an attempts one is not', () => {
    expect(relaxedWhere({ op: 'AND', items: [{ field: 'order.source', operator: 'is', value: 'TikTok' }] }, NOW)).toEqual({ source: 'TikTok' });
    expect(relaxedWhere({ op: 'AND', items: [{ field: 'order.attempts', operator: 'gte', value: 2 }] }, NOW)).toBeNull();
    // One branch of an OR that cannot be a query makes the whole OR no narrower.
    expect(relaxedWhere({ op: 'OR', items: [{ field: 'order.source', operator: 'is', value: 'TikTok' }, { field: 'order.attempts', operator: 'gte', value: 2 }] }, NOW)).toBeNull();
  });
});
