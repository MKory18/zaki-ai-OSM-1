import { describe, expect, it } from 'vitest';
import { EMPTY_ENGINE_DOCUMENT, validateEngineDocument, validateRule, type EngineDocument, type Rule } from './model';
import { oneOffChange } from './oneoff';
import { endReasonOf, momentOf, oneOffStatus, resolve, type AgentContext } from './resolve';
import { describeChange } from './storage';
import { NEUTRAL_QUEUE } from './segments';
import { BUCKET_KEYS, type BucketKey } from './registry';

/** The life of a one-off (RE2f): the fields, the status, the end that stays, and the four buttons' pure changes. */

const NOW = new Date('2026-12-01T10:00:00Z');
const T = momentOf(NOW, 'UTC');
const rule = (over: Partial<Rule> = {}): Rule => ({
  id: 'r1', nameAr: 'عابرة', enabled: true, locked: false, blend: 'REPLACE', when: { kind: 'SCHEDULE', schedule: { kind: 'RECURRING', weekdays: [] } },
  filters: null, then: [{ action: 'PULL', buckets: ['NO_ANSWER_DUE'] }], limits: {}, end: { durationMinutes: 120 }, oneOff: true, ...over,
});
const doc = (rules: Rule[]): EngineDocument => ({ ...EMPTY_ENGINE_DOCUMENT, enabled: true, rules, assignments: rules.map((r) => ({ id: `as-${r.id}`, ruleId: r.id, userIds: ['a1'], roleIds: [] })) });
const AT = '2026-12-01T09:00:00.000Z';

describe('the fields are optional and additive', () => {
  it('a document saved before them reads as it did, and keeps no field it was not given', () => {
    const checked = validateRule(rule());
    expect(checked.ok && Object.keys(checked.value)).not.toEqual(expect.arrayContaining(['startedAt', 'endedAt', 'endReason']));
    expect(validateEngineDocument(doc([rule()])).ok).toBe(true);
  });

  it('are kept when valid, only on a one-off, and an end always has its reason', () => {
    expect(validateRule(rule({ startedAt: AT, endedAt: AT, endReason: 'AT' }))).toMatchObject({ ok: true, value: { endedAt: AT, endReason: 'AT' } });
    expect(validateRule(rule({ oneOff: false, end: null, startedAt: AT }))).toMatchObject({ ok: false, errorAr: 'بداية القاعدة ونهايتها بتنكتب بس على القاعدة العابرة' });
    expect(validateRule(rule({ endedAt: AT }))).toMatchObject({ ok: false, errorAr: 'القاعدة المنتهية لازم إلها وقت وسبب انتهاء مع بعض' });
    expect(validateRule(rule({ endedAt: AT, endReason: 'NOPE' as never }))).toMatchObject({ ok: false, errorAr: 'سبب الانتهاء مش معروف' });
    expect(validateRule(rule({ startedAt: 'yesterday' }))).toMatchObject({ ok: false, errorAr: 'وقت بداية القاعدة العابرة غلط' });
  });
});

describe('the status, and an end that is final', () => {
  it('RUNNING, ENDED, PERMANENT', () => {
    const run = { startedAtMs: NOW.getTime() - 60 * 60_000 };
    expect(oneOffStatus(rule(), run, {}, T)).toBe('RUNNING');
    expect(oneOffStatus(rule(), { startedAtMs: NOW.getTime() - 121 * 60_000 }, {}, T)).toBe('ENDED');
    expect(oneOffStatus(rule({ oneOff: false, end: null }), undefined, {}, T)).toBe('PERMANENT');
  });

  it('says why: the date, the duration, the count, the condition', () => {
    expect(endReasonOf(rule({ end: { at: '2026-11-30' } }), undefined, {}, T)).toBe('AT');
    expect(endReasonOf(rule(), { startedAtMs: NOW.getTime() - 130 * 60_000 }, {}, T)).toBe('DURATION');
    expect(endReasonOf(rule({ end: { count: 3 } }), { uses: 3 }, {}, T)).toBe('COUNT');
    expect(endReasonOf(rule({ end: { until: { op: 'AND', items: [{ field: 'time.hour', operator: 'gte', value: 10 }] } } }), undefined, { time: { hour: 10, weekday: 2, date: T.date } }, T)).toBe('UNTIL');
    expect(endReasonOf(rule(), { startedAtMs: NOW.getTime() - 10 * 60_000 }, {}, T)).toBeNull();
  });

  it('a persisted end stays ended whatever the counts say later, and the resolver shows the base', () => {
    const ended = rule({ end: { count: 5 }, endedAt: AT, endReason: 'COUNT' });
    expect(endReasonOf(ended, { uses: 0 }, {}, T)).toBe('COUNT');
    expect(oneOffStatus(ended, { uses: 0 }, {}, T)).toBe('ENDED');
    const base = { buckets: ['NEW', 'NO_ANSWER_DUE'] as BucketKey[], filters: {}, caps: {}, stack: {} };
    const agent: AgentContext = {
      id: 'a1', roleIds: [], workFrom: 0, workTo: 1439, counters: {},
      facts: { role: '', inShift: true, inHand: 0, doneToday: Object.fromEntries(BUCKET_KEYS.map((b) => [b, 0])) as never, quotaLeft: Object.fromEntries(BUCKET_KEYS.map((b) => [b, null])) as never },
    };
    const answer = resolve({ document: doc([ended]), base, queue: NEUTRAL_QUEUE, runs: { r1: { uses: 0 } } }, agent, T);
    expect(answer.buckets).toEqual(base.buckets);
    expect(answer.why.map((w) => w.code)).toEqual(['ENDED']);
    expect(resolve({ document: doc([rule()]), base, queue: NEUTRAL_QUEUE, runs: { r1: { uses: 0, startedAtMs: NOW.getTime() } } }, agent, T).buckets).toEqual(['NO_ANSWER_DUE']);
  });
});

describe('the four buttons, as pure changes', () => {
  const running = doc([rule({ end: { at: '2026-12-05', durationMinutes: 60, count: 4 }, limits: { count: 4 } })]);
  const refused = (d: EngineDocument, edit: Parameters<typeof oneOffChange>[1]) => {
    const made = oneOffChange(d, edit, NOW, T.date);
    return made.ok ? null : made.errorAr;
  };

  it('«مدّدها»: each dimension only where the rule has it, count in both places, nothing else touched', () => {
    const made = oneOffChange(running, { kind: 'EXTEND_ONEOFF', ruleId: 'r1', byMinutes: 30, toDate: '2026-12-09', byCount: 6 }, NOW, T.date);
    expect(made).toEqual({ ok: true, value: { kind: 'EDIT_RULE', ruleId: 'r1', patch: { end: { at: '2026-12-09', durationMinutes: 90, count: 10 }, limits: { count: 10 } } } });
    expect(refused(running, { kind: 'EXTEND_ONEOFF', ruleId: 'r1', toDate: '2026-12-05' })).toBe('التمديد لازم يكون لتاريخ بعد تاريخ النهاية الحالي.');
    expect(refused(running, { kind: 'EXTEND_ONEOFF', ruleId: 'r1', byMinutes: 600_000 })).toContain('سنة');
    expect(refused(running, { kind: 'EXTEND_ONEOFF', ruleId: 'r1', byMinutes: 1.5 })).toContain('رقم صحيح');
    expect(refused(running, { kind: 'EXTEND_ONEOFF', ruleId: 'r1', byCount: 0 })).toContain('موجب');
  });

  it('«خلّصها هلق» and «خليها دايمة»', () => {
    expect(oneOffChange(running, { kind: 'END_ONEOFF', ruleId: 'r1' }, NOW, T.date)).toEqual({ ok: true, value: { kind: 'EDIT_RULE', ruleId: 'r1', patch: { endedAt: NOW.toISOString(), endReason: 'MANUAL' } } });
    const kept = oneOffChange(running, { kind: 'KEEP_ONEOFF', ruleId: 'r1' }, NOW, T.date);
    expect(kept).toMatchObject({ ok: true, value: { patch: { oneOff: false, end: null, limits: {} } } });
  });

  it('«استعمليها تاني»: only an ended one; a fresh id; the same people; a past date needs a new end', () => {
    const old = rule({ end: { at: '2026-11-20' }, startedAt: AT, endedAt: AT, endReason: 'AT' });
    const library = doc([old]);
    expect(refused(running, { kind: 'REUSE_ONEOFF', ruleId: 'r1', newId: 'n1' })).toContain('لسا شغّالة');
    expect(refused(library, { kind: 'REUSE_ONEOFF', ruleId: 'r1', newId: 'r1' })).toContain('المعرّف مستخدم');
    expect(refused(library, { kind: 'REUSE_ONEOFF', ruleId: 'r1', newId: 'n1' })).toContain('فات');
    const made = oneOffChange(library, { kind: 'REUSE_ONEOFF', ruleId: 'r1', newId: 'n1', end: { durationMinutes: 45 } }, NOW, T.date);
    expect(made).toMatchObject({ ok: true, value: { kind: 'SAVE_RULE', assignment: { userIds: ['a1'], roleIds: [] }, rule: { id: 'n1', enabled: true, end: { durationMinutes: 45 }, nameAr: 'عابرة (من جديد)' } } });
    expect(made.ok && 'rule' in made.value && Object.keys(made.value.rule)).not.toEqual(expect.arrayContaining(['endedAt', 'endReason', 'startedAt']));
  });

  it('an ended one refuses every other button; a rule that is not a one-off refuses all', () => {
    const library = doc([rule({ endedAt: AT, endReason: 'MANUAL' }), rule({ id: 'p', oneOff: false, end: null })]);
    for (const kind of ['EXTEND_ONEOFF', 'END_ONEOFF', 'KEEP_ONEOFF'] as const) expect(refused(library, { kind, ruleId: 'r1', byMinutes: 5 } as never)).toContain('انتهت');
    expect(refused(library, { kind: 'END_ONEOFF', ruleId: 'p' })).toBe('هاي مش قاعدة عابرة.');
  });
});

describe('the audit sentences', () => {
  it('say what ended and why, what was kept and what was extended — and never "edited" on top of them', () => {
    const before = doc([rule()]);
    expect(describeChange(before, doc([rule({ endedAt: AT, endReason: 'DURATION' })]))).toEqual(['انتهت القاعدة العابرة «عابرة»: خلصت المدة']);
    expect(describeChange(before, doc([rule({ oneOff: false, end: null })]))).toEqual(['صارت القاعدة «عابرة» دايمة']);
    expect(describeChange(before, doc([rule({ end: { durationMinutes: 180 } })]))).toEqual(['اتمدّدت القاعدة العابرة «عابرة»']);
    expect(describeChange(before, doc([rule({ startedAt: AT })]))).toEqual([]);
  });
});
