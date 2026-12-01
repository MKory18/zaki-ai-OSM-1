import { describe, expect, it } from 'vitest';
import { validateRule, type EngineDocument, type Rule } from './model';
import { agentContextOf, agentSegments, evaluateGrid, HORIZON_DAYS, isWorking, NEUTRAL_QUEUE, type ConflictAgent, type GridInput } from './segments';
import { momentOf, resolve } from './resolve';

const INSTANT = new Date('2026-12-01T09:00:00Z'); // Tuesday
const A: ConflictAgent = { id: 'a1', nameAr: 'موظفة X', workFrom: 540, workTo: 1020, restDays: [5], restToday: false, disabled: false, jobRoleIds: [], shiftsToday: [], attendance: { checkedIn: false, checkedOut: false, firstInAtMs: null, lastOutAtMs: null } };
const rule = (id: string, over: Partial<Rule> = {}): Rule => {
  const r: Rule = { id, nameAr: id, enabled: true, locked: false, blend: 'REPLACE', when: { kind: 'SCHEDULE', schedule: { kind: 'RECURRING', weekdays: [], window: { from: '11:00', to: '13:30' } } }, filters: null, then: [{ action: 'PULL', buckets: ['NEW'] }], limits: {}, end: null, oneOff: false, ...over };
  const ok = validateRule(r);
  if (!ok.ok) throw new Error(ok.errorAr);
  return r;
};
const input = (rules: Rule[]): GridInput => ({
  document: { version: 1, enabled: true, rules, plans: [], assignments: rules.map((r) => ({ id: r.id, ruleId: r.id, userIds: ['a1'], roleIds: [] })) } satisfies EngineDocument,
  agents: [A],
  base: { buckets: ['NEW', 'NO_ANSWER_DUE'], filters: {}, caps: {}, stack: {} },
  queue: NEUTRAL_QUEUE,
  instant: INSTANT,
  timezone: 'UTC',
});

describe('the time grid', () => {
  it('cuts at the change points — rule window, shift, shift edges — and never per minute', () => {
    const segs = agentSegments(input([rule('r1')]), A).filter((s) => s.dayIndex === 0);
    const cuts = segs.map((s) => s.from);
    for (const p of [0, 540, 600, 660, 810, 960, 1020]) expect(cuts).toContain(p);
    expect(segs.length).toBeLessThan(15);
    expect(agentSegments(input([rule('r1')]), A)).toHaveLength(segs.length * HORIZON_DAYS); // the same cuts every day
  });
  it('covers the 7 days and each segment says whether she can pull in it (rest day, outside hours)', () => {
    const segs = agentSegments(input([]), A);
    expect(new Set(segs.map((s) => s.date)).size).toBe(HORIZON_DAYS);
    expect(segs.filter((s) => s.weekday === 5).every((s) => !s.working)).toBe(true);
    expect(segs.find((s) => s.dayIndex === 0 && s.from === 540)?.working).toBe(true);
    expect(segs.find((s) => s.dayIndex === 0 && s.from === 0)?.working).toBe(false);
    expect(isWorking({ ...A, disabled: true }, 2, 600)).toBe(false);
  });
  it('one resolver: every segment’s answer is resolve()’s, at any minute inside it', () => {
    const inp = input([rule('r1'), rule('r2', { blend: 'ADD', limits: { perDay: 3 }, when: { kind: 'SCHEDULE', schedule: { kind: 'RECURRING', weekdays: [2, 3], window: { from: '09:30', to: '15:00' } } } })]);
    for (const s of evaluateGrid(inp)) {
      for (const minute of [s.from, Math.floor((s.from + s.to) / 2), s.to - 1]) {
        const moment = { ...momentOf(INSTANT, 'UTC'), date: s.date, minute, weekday: s.weekday, instantMs: 0 };
        const direct = resolve({ document: inp.document, base: inp.base, queue: inp.queue }, agentContextOf(A, s.working), moment);
        expect(JSON.stringify(direct)).toBe(JSON.stringify(s.resolved));
      }
    }
  });
});
