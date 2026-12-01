import { World, minutesBefore, pullFrom, rule } from './pull-proof-world';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

/**
 * RE2a3 — «خلّصتي حصتك بهالوقت». Through the REAL `POST /api/confirmation/pull`: when the engine is ON and her quotas are what stopped her while orders wait, the answer keeps the
 * status (404) and the code (`QUEUE_EMPTY`) the desk already handles and says so in the desk's voice — with when it reopens where the resolver knows. Every other empty answer is
 * what it was: no `errorAr`.
 */

let route: () => Promise<Response>;
beforeAll(async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  route = (await import('@/app/api/confirmation/pull/route')).POST;
});
afterAll(() => vi.useRealTimers());

const SAID = 'خلّصتي حصتك بهالوقت';
const quota = (per: 'HOUR' | 'DAY' | 'IN_HAND' | 'RUN', limit: number) => rule('q', { then: [pullFrom(['NEW']), { action: 'QUOTA', bucket: 'NEW', per, limit }] });
const twoNew = (w: World): void => {
  w.order({ id: 'new-1', createdAt: minutesBefore(w.now, 900) });
  w.order({ id: 'new-2', createdAt: minutesBefore(w.now, 800) });
};

describe('her quotas are spent while orders wait', () => {
  it('per day: same status, same code, the sentence and «بكرا»', async () => {
    const w = new World(['a1']);
    twoNew(w);
    w.setEngine([quota('DAY', 1)]);
    expect((await w.pull(route, 'a1')).id).toBe('new-1');
    const refused = await w.pull(route, 'a1');
    expect(refused.status).toBe(404);
    expect(refused.body.code).toBe('QUEUE_EMPTY');
    expect(refused.body.errorAr).toBe(`${SAID} — بتنفتح من جديد بكرا`);
    expect(typeof refused.body.error).toBe('string'); // the field the desk always had stays
  });

  it('per hour: «خلال ساعة»', async () => {
    const w = new World(['a1']);
    twoNew(w);
    w.setEngine([quota('HOUR', 1)]);
    await w.pull(route, 'a1');
    expect((await w.pull(route, 'a1')).body.errorAr).toBe(`${SAID} — بتنفتح من جديد خلال ساعة`);
  });

  it('in her hand or per run: the sentence, with no time promised', async () => {
    for (const per of ['IN_HAND', 'RUN'] as const) {
      const w = new World(['a1']);
      twoNew(w);
      w.setEngine([quota(per, 1)]);
      await w.pull(route, 'a1');
      const refused = await w.pull(route, 'a1');
      expect(refused.status).toBe(404);
      expect(refused.body.errorAr).toBe(SAID);
    }
  });

  it('a quota of ZERO says it from the very first press', async () => {
    const w = new World(['a1']);
    twoNew(w);
    w.setEngine([quota('DAY', 0)]);
    const refused = await w.pull(route, 'a1');
    expect(refused.status).toBe(404);
    expect(refused.body.errorAr).toBe(`${SAID} — بتنفتح من جديد بكرا`);
  });
});

describe('every other empty answer is as it was', () => {
  it('quota spent but NOTHING is waiting: the plain «no orders»', async () => {
    const w = new World(['a1']);
    w.order({ id: 'new-1', createdAt: minutesBefore(w.now, 900) });
    w.setEngine([quota('DAY', 1)]);
    await w.pull(route, 'a1');
    const empty = await w.pull(route, 'a1');
    expect(empty.status).toBe(404);
    expect(empty.body.code).toBe('QUEUE_EMPTY');
    expect(empty.body.errorAr).toBeUndefined();
  });

  it('a bucket spent but another still deals: she is dealt an order, no sentence', async () => {
    const w = new World(['a1']);
    twoNew(w);
    w.order({ id: 'retry-1', createdAt: minutesBefore(w.now, 700), confirmationStatus: 'NO_ANSWER', attempts: 1 });
    w.setEngine([rule('q', { then: [pullFrom(['NEW', 'NO_ANSWER_DUE']), { action: 'QUOTA', bucket: 'NEW', per: 'DAY', limit: 1 }] })]);
    expect((await w.pull(route, 'a1')).id).toBe('new-1');
    const second = await w.pull(route, 'a1');
    expect(second.id).toBe('retry-1');
    expect(second.body.errorAr).toBeUndefined();
  });

  it('engine off (the way back): the plain «no orders» even with the same orders waiting', async () => {
    const w = new World(['a1']);
    w.setEngine([quota('DAY', 0)]);
    w.switchEngine(false);
    twoNew(w);
    await w.pull(route, 'a1');
    await w.pull(route, 'a1');
    const empty = await w.pull(route, 'a1');
    expect(empty.status).toBe(404);
    expect(empty.body.errorAr).toBeUndefined();
  });

  it('the queue is simply empty: the plain «no orders»', async () => {
    const w = new World(['a1']);
    w.setEngine([quota('DAY', 3)]);
    const empty = await w.pull(route, 'a1');
    expect(empty.status).toBe(404);
    expect(empty.body.errorAr).toBeUndefined();
  });
});
