import { World, minutesBefore, piece, pullFrom, rule, stackOf } from './pull-proof-world';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { Rule } from './model';

/**
 * THE COST OF THE ENGINE ON ONE PULL: 50 rules over 20 agents on the database in memory — the whole pull with the engine ON against the same pull with it OFF. The
 * difference (the resolver, the adapter's reads and the window) must stay under 25 ms. The number measured is printed with the failure message; the budget is the
 * owner's.
 */

let route: () => Promise<Response>;
beforeAll(async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  route = (await import('@/app/api/confirmation/pull/route')).POST;
});
afterAll(() => vi.useRealTimers());

const BUDGET_MS = 25;
const agents = Array.from({ length: 20 }, (_, i) => `a${i + 1}`);

function rules(): Rule[] {
  return Array.from({ length: 50 }, (_, i) =>
    rule(`r${String(i).padStart(2, '0')}`, {
      blend: i % 5 === 4 ? 'ORDER' : 'REPLACE',
      oneOff: false,
      filters: i % 3 === 0 ? { op: 'AND', items: [{ field: 'order.value', operator: 'gte', value: i }] } : null,
      then: [pullFrom(i % 2 ? ['NEW', 'NO_ANSWER_DUE'] : ['NEW', 'DEFERRED_DUE', 'NO_ANSWER_DUE'], stackOf(piece('NEWEST'), piece('SOURCE_RANK', { ranking: ['TikTok', 'Facebook'] }))), ...(i % 4 === 0 && i % 5 !== 4 ? [{ action: 'QUOTA', per: 'DAY', limit: 500 }] : [])],
    })
  );
}

async function timed(on: boolean): Promise<number> {
  const w = new World(agents);
  for (let i = 0; i < 120; i++) w.order({ id: `o${i}`, createdAt: minutesBefore(w.now, 2000 - i), source: i % 3 ? 'TikTok' : 'Facebook', totalAmount: i });
  if (on) w.setEngine(rules(), agents);
  const spent: number[] = [];
  for (let i = 0; i < 40; i++) {
    const agent = agents[i % agents.length];
    const started = performance.now();
    const got = await w.pull(route, agent);
    spent.push(performance.now() - started);
    expect(got.id, `pull ${i}`).not.toBeNull();
  }
  expect(w.faults).toEqual([]);
  spent.sort((a, b) => a - b);
  return spent[Math.floor(spent.length / 2)];
}

describe('one pull with 50 rules and 20 agents', () => {
  it(`adds under ${BUDGET_MS} ms (median of 40 pulls, engine ON minus engine OFF)`, async () => {
    await timed(false); // warm up
    const off = await timed(false);
    const on = await timed(true);
    const added = on - off;
    expect(added, `engine ON ${on.toFixed(2)} ms, OFF ${off.toFixed(2)} ms, added ${added.toFixed(2)} ms`).toBeLessThan(BUDGET_MS);
  });
});
