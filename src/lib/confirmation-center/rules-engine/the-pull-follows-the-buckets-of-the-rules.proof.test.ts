import { World, at, between, minutesBefore, pullFrom, rule, where } from './pull-proof-world';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

/**
 * RE2a2 PROOF — THE BUCKETS. The real `POST /api/confirmation/pull` over the replay's strict database in memory, the clock injected, the store's rules written in the
 * format the engine's door keeps them in. «New» · «due postponed» · «due no-answer» are the shared buckets; a rule restricts, adds or replaces which of them a girl
 * pulls from, and when it ends, is switched off, or the engine is switched off, the pull is today's again.
 */

let route: () => Promise<Response>;
beforeAll(async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  route = (await import('@/app/api/confirmation/pull/route')).POST;
});
afterAll(() => vi.useRealTimers());

/** One order in each shared bucket, the new one the OLDEST by its age — so «today» deals it first. */
function seedThree(w: World): void {
  w.order({ id: 'new-1', createdAt: minutesBefore(w.now, 600) });
  w.order({ id: 'noans-1', createdAt: minutesBefore(w.now, 500), confirmationStatus: 'NO_ANSWER', attempts: 1 });
  w.order({ id: 'def-1', createdAt: minutesBefore(w.now, 400), confirmationStatus: 'POSTPONED', postponedUntil: minutesBefore(w.now, 5) });
}

const ids = async (w: World, agent: string, n: number): Promise<(string | null)[]> => {
  const out: (string | null)[] = [];
  for (let i = 0; i < n; i++) out.push((await w.pull(route, agent)).id);
  return out;
};

describe('a rule says WHICH buckets she pulls from, and when', () => {
  it('«she pulls only no-answer and deferred, from 16 to 18»: inside the window nothing else, outside it today, for her alone', async () => {
    const w = new World(['a1', 'a2']);
    seedThree(w);
    w.order({ id: 'new-2', createdAt: minutesBefore(w.now, 300) });
    w.setEngine([rule('only-late', { when: between('16:00', '18:00'), then: [pullFrom(['NO_ANSWER_DUE', 'DEFERRED_DUE'])] })], ['a1']);

    w.goto(at(15, 0));
    expect((await w.pull(route, 'a1')).id).toBe('new-1'); // outside the window: today's order
    w.goto(at(16, 30));
    expect((await w.pull(route, 'a2')).id).toBe('new-2'); // not assigned: today's order, whatever the hour
    expect(w.line('new-2')?.engine).toBeUndefined();
    expect(await ids(w, 'a1', 3)).toEqual(['noans-1', 'def-1', null]); // «no-answer first, then the deferred»; nothing falls through to «new»
    w.goto(at(18, 30));
    w.order({ id: 'new-3', createdAt: minutesBefore(w.now, 5) });
    expect((await w.pull(route, 'a1')).id).toBe('new-3'); // the window is over: the base is back by itself
    expect(w.faults).toEqual([]);
  });

  it('switching the rule OFF, or the engine OFF, is today’s pull at the next pull', async () => {
    const w = new World(['a1']);
    seedThree(w);
    const only = rule('only-late', { then: [pullFrom(['NO_ANSWER_DUE'])] });
    w.setEngine([only]);
    expect((await w.pull(route, 'a1')).id).toBe('noans-1');
    w.switchRule('only-late', false);
    expect((await w.pull(route, 'a1')).id).toBe('new-1');
    w.switchRule('only-late', true);
    w.order({ id: 'noans-2', createdAt: minutesBefore(w.now, 100), confirmationStatus: 'NO_ANSWER', attempts: 1 });
    expect((await w.pull(route, 'a1')).id).toBe('noans-2');
    w.switchEngine(false);
    w.order({ id: 'new-9', createdAt: minutesBefore(w.now, 700) });
    expect((await w.pull(route, 'a1')).id).toBe('new-9'); // engine off, the rule still saved: today's oldest new
    expect(w.line('new-9')?.engine).toBeUndefined();
  });

  it('the history line says which bucket and which rules dealt it — and only when the engine dealt', async () => {
    const w = new World(['a1']);
    seedThree(w);
    w.setEngine([rule('r1', { then: [pullFrom(['DEFERRED_DUE'])] })]);
    expect((await w.pull(route, 'a1')).id).toBe('def-1');
    expect(w.line('def-1')).toMatchObject({ why: 'POSTPONED_DUE', engine: { bucket: 'DEFERRED_DUE', rules: ['r1'] } });
  });
});

describe('the four blend modes', () => {
  it('REPLACE: the rule’s buckets are the only ones', async () => {
    const w = new World(['a1']);
    seedThree(w);
    w.setEngine([rule('r1', { blend: 'REPLACE', then: [pullFrom(['DEFERRED_DUE'])] })]);
    expect(await ids(w, 'a1', 2)).toEqual(['def-1', null]);
  });

  it('RESTRICT: only what today’s order and the rule share', async () => {
    const w = new World(['a1']);
    seedThree(w);
    w.setEngine([rule('r1', { blend: 'RESTRICT', then: [pullFrom(['NEW', 'NO_ANSWER_DUE'])] })]);
    expect(await ids(w, 'a1', 3)).toEqual(['new-1', 'noans-1', null]); // «deferred» left out; the base order of the rest kept
  });

  it('ADD: a bucket joins the ones she has, after them', async () => {
    const w = new World(['a1']);
    seedThree(w);
    // r2 is the weaker layer (the larger id), so it applies first: replace → [new], then r1 adds «deferred».
    w.setEngine([rule('r2', { blend: 'REPLACE', then: [pullFrom(['NEW'])] }), rule('r1', { blend: 'ADD', then: [pullFrom(['DEFERRED_DUE'])] })]);
    expect(await ids(w, 'a1', 3)).toEqual(['new-1', 'def-1', null]); // «no-answer» was never added
  });

  it('ORDER: changes the order inside a bucket and never who is in', async () => {
    const w = new World(['a1']);
    w.order({ id: 'old', createdAt: minutesBefore(w.now, 300) });
    w.order({ id: 'young', createdAt: minutesBefore(w.now, 10) });
    w.order({ id: 'noans', createdAt: minutesBefore(w.now, 500), confirmationStatus: 'NO_ANSWER', attempts: 1 });
    w.setEngine([rule('r1', { blend: 'ORDER', then: [pullFrom(['NEW'], { none: false, pieces: [{ piece: 'NEWEST', on: true, params: {} }] })] })]);
    expect(await ids(w, 'a1', 4)).toEqual(['young', 'old', 'noans', null]); // «no-answer» still pulled after «new»: ORDER did not remove it
  });
});

describe('a rule that ends, an event, a switch', () => {
  it('a one-off ends by COUNT: after the second pull through it the base returns by itself', async () => {
    const w = new World(['a1']);
    seedThree(w);
    w.order({ id: 'noans-2', createdAt: minutesBefore(w.now, 450), confirmationStatus: 'NO_ANSWER', attempts: 1 });
    w.order({ id: 'noans-3', createdAt: minutesBefore(w.now, 440), confirmationStatus: 'NO_ANSWER', attempts: 1 });
    w.setEngine([rule('once', { oneOff: true, end: { count: 2 }, then: [pullFrom(['NO_ANSWER_DUE'])] })]);
    expect(await ids(w, 'a1', 3)).toEqual(['noans-1', 'noans-2', 'new-1']);
  });

  it('a rule ends by TIME: a duration from its first use, and a date', async () => {
    const w = new World(['a1']);
    seedThree(w);
    w.order({ id: 'noans-2', createdAt: minutesBefore(w.now, 450), confirmationStatus: 'NO_ANSWER', attempts: 1 });
    w.order({ id: 'noans-3', createdAt: minutesBefore(w.now, 440), confirmationStatus: 'NO_ANSWER', attempts: 1 });
    w.setEngine([rule('hour', { end: { durationMinutes: 30 }, then: [pullFrom(['NO_ANSWER_DUE'])] })]);
    expect((await w.pull(route, 'a1')).id).toBe('noans-1');
    w.advance(10);
    expect((await w.pull(route, 'a1')).id).toBe('noans-2');
    w.advance(30);
    expect((await w.pull(route, 'a1')).id).toBe('new-1'); // 30 minutes passed since its first use

    const d = new World(['a1'], at(10));
    seedThree(d);
    d.setEngine([rule('dated', { end: { at: '2026-12-01' }, then: [pullFrom(['NO_ANSWER_DUE'])] })]);
    expect((await d.pull(route, 'a1')).id).toBe('noans-1'); // the whole day it names still counts
    d.goto(at(10, 0, 2));
    expect((await d.pull(route, 'a1')).id).toBe('new-1');
  });

  it('«when «new» runs out»: the rule fires only while nothing new is waiting', async () => {
    const w = new World(['a1']);
    w.order({ id: 'new-1', createdAt: minutesBefore(w.now, 600) });
    w.order({ id: 'noans-1', createdAt: minutesBefore(w.now, 500), confirmationStatus: 'NO_ANSWER', attempts: 1 });
    w.order({ id: 'def-1', createdAt: minutesBefore(w.now, 400), confirmationStatus: 'POSTPONED', postponedUntil: minutesBefore(w.now, 5) });
    w.setEngine([rule('when-empty', { when: { kind: 'EVENT', event: 'NEW_EMPTY' }, then: [pullFrom(['DEFERRED_DUE'])] })]);
    // «new» waits: the event does not fire, today's order.
    expect((await w.pull(route, 'a1')).id).toBe('new-1');
    // «new» is empty: the rule fires — only the deferred one, so the no-answer one is left.
    expect(await ids(w, 'a1', 2)).toEqual(['def-1', null]);
  });

  it('«when the queue is over N»: the rule fires while more than N wait, and stops when it is not', async () => {
    const w = new World(['a1']);
    for (let i = 1; i <= 3; i++) w.order({ id: `new-${i}`, createdAt: minutesBefore(w.now, 600 - i) });
    for (let i = 1; i <= 2; i++) w.order({ id: `noans-${i}`, createdAt: minutesBefore(w.now, 300 - i), confirmationStatus: 'NO_ANSWER', attempts: 1 });
    w.setEngine([rule('busy', { when: { kind: 'EVENT', event: 'QUEUE_OVER', threshold: 3 }, then: [pullFrom(['NO_ANSWER_DUE'])] })]);
    // 5 wait (> 3): the rule fires and she is given the no-answer ones first; at 3 left it stops and the base is back.
    expect(await ids(w, 'a1', 3)).toEqual(['noans-1', 'noans-2', 'new-1']);
  });

  it('«at the start of her shift» and «at the end of it»: the first and the last hour of her working day', async () => {
    const start = rule('start', { when: { kind: 'EVENT', event: 'SHIFT_START' }, then: [pullFrom(['NO_ANSWER_DUE'])] });
    const end = rule('end', { when: { kind: 'EVENT', event: 'SHIFT_END' }, then: [pullFrom(['DEFERRED_DUE'])] });
    for (const [hour, minute, expected] of [[0, 30, 'noans-1'], [10, 0, 'new-1'], [23, 10, 'def-1']] as const) {
      const w = new World(['a1'], at(hour, minute));
      seedThree(w);
      w.setEngine([start, end]);
      expect((await w.pull(route, 'a1')).id).toBe(expected);
    }
  });

  it('SWITCH_RULE: a layer that fits turns another rule on', async () => {
    const w = new World(['a1']);
    seedThree(w);
    w.setEngine([
      rule('r-a', { then: [{ action: 'SWITCH_RULE', ruleId: 'r-b', on: true }] }),
      rule('r-b', { enabled: false, then: [pullFrom(['DEFERRED_DUE'])] }),
    ]);
    expect((await w.pull(route, 'a1')).id).toBe('def-1'); // r-b is saved OFF and r-a turned it on
    w.switchRule('r-a', false);
    expect((await w.pull(route, 'a1')).id).toBe('new-1'); // without r-a it stays off: today's order
  });

  it('a rule that is locked, or assigned to somebody else, changes nothing', async () => {
    const w = new World(['a1', 'a2']);
    seedThree(w);
    w.setEngine([rule('locked', { locked: true, then: [pullFrom(['DEFERRED_DUE'])] })]);
    expect((await w.pull(route, 'a1')).id).toBe('new-1');
    w.order({ id: 'def-2', createdAt: minutesBefore(w.now, 390), confirmationStatus: 'POSTPONED', postponedUntil: minutesBefore(w.now, 4) });
    w.setEngine([rule('hers', { then: [pullFrom(['NO_ANSWER_DUE'])] })], ['a2']);
    expect((await w.pull(route, 'a1')).id).toBe('def-1'); // not hers: today's order («deferred» before «no-answer»)
    expect((await w.pull(route, 'a2')).id).toBe('noans-1'); // hers: only «no-answer»
  });

  it('a rule for a ROLE reaches whoever holds it', async () => {
    const w = new World(['a1', 'a2']);
    seedThree(w);
    w.mem.insert('confirmationJobRole', { id: 'role-late', companyId: w.ids.companyId, storeId: w.ids.storeId, name: 'مسائي', isActive: true });
    w.mem.insert('confirmationJobRoleMember', { companyId: w.ids.companyId, roleId: 'role-late', jobRoleId: 'role-late', userId: 'a1' });
    w.setEngine([rule('late', { then: [pullFrom(['DEFERRED_DUE'])] })], { roleIds: ['role-late'] });
    expect((await w.pull(route, 'a2')).id).toBe('new-1');
    expect((await w.pull(route, 'a1')).id).toBe('def-1');
  });

  it('a bucket this build does not deal yet (returns, win-back) is passed over, not an error', async () => {
    const w = new World(['a1']);
    seedThree(w);
    w.setEngine([rule('r1', { then: [pullFrom(['RETURNS', 'WINBACK_NEW', 'NEW'])] })]);
    expect((await w.pull(route, 'a1')).id).toBe('new-1');
    expect(w.faults).toEqual([]);
  });
});

describe('the pull still answers for itself', () => {
  it('a filter on order fields never leaves the bucket (the rule’s filter is kept per bucket)', async () => {
    const w = new World(['a1']);
    w.order({ id: 'a', createdAt: minutesBefore(w.now, 300), source: 'Manual' });
    w.order({ id: 'b', createdAt: minutesBefore(w.now, 200), source: 'TikTok' });
    w.setEngine([rule('tiktok', { filters: where('order.source', 'is', 'TikTok'), then: [pullFrom(['NEW'])] })]);
    expect(await ids(w, 'a1', 2)).toEqual(['b', null]);
  });
});
