import { describe, expect, it } from 'vitest';
import { applyChange, type GuardState } from './guard';
import { validateRule, type EngineDocument } from './model';
import { momentOf, resolve, type AgentContext } from './resolve';
import { NEUTRAL_QUEUE, type ConflictAgent, type ConflictBase } from './segments';
import { RULE_TEMPLATES, templateRule, type RuleTemplate, type TemplateInput } from './templates';

/**
 * RE1d — the owner's A4b examples as saved-rule templates. Each is an ORDINARY rule: it is valid, it round-trips through `applyChange` on a sample desk, and it
 * resolves to what its sentence says. No staff name anywhere: the desk is «موظفة X…».
 */

const agent = (id: string, role: string): ConflictAgent => ({ id, nameAr: `موظفة ${id}`, workFrom: 600, workTo: 1320, restDays: [], restToday: false, disabled: false, jobRoleIds: [role], shiftsToday: [], attendance: { checkedIn: false, checkedOut: false, firstInAtMs: null, lastOutAtMs: null } });
const DESK = { timezone: 'UTC', agents: [agent('a1', 'role-x'), agent('a2', 'role-x'), agent('a3', 'role-y'), agent('a4', 'role-y')] };
const BASE: ConflictBase = { buckets: ['NEW', 'DEFERRED_DUE', 'NO_ANSWER_DUE', 'WINBACK_NEW', 'WINBACK_OLD'], filters: {}, caps: {}, stack: {}, pullsPerHour: 12 };
const EMPTY: EngineDocument = { version: 1, enabled: true, rules: [], plans: [], assignments: [] };
const INSTANT = new Date('2026-12-01T09:00:00Z'); // Tuesday
const state = (document: EngineDocument = EMPTY): GuardState => ({ document, context: { desk: DESK, base: BASE, instant: INSTANT } });
const INPUT: TemplateInput = { id: 'tpl', userIds: ['a1'], roleIds: [], sources: ['web', 'facebook'], ranges: [{ from: 21, to: 35 }, { from: 50, to: 80 }] };
const ctx = (id: string, roles: string[]): AgentContext => ({ id, roleIds: roles, workFrom: 600, workTo: 1320, facts: { role: roles[0] ?? '', inShift: true, inHand: 0, doneToday: {} as never, quotaLeft: {} as never }, counters: {} });
const at = (date: string, hour: number) => ({ ...momentOf(new Date(`${date}T00:00:00Z`), 'UTC'), minute: hour * 60 });

describe('the six templates are ordinary, valid rules', () => {
  it('the list is exactly the owner\'s six sentences', () => {
    expect(RULE_TEMPLATES.map((t) => t.sentenceAr)).toEqual([
      'اسحب 20 استرجاع/مرتجع من الملغي من 3 أيام وأقدم، الساعة 2 بكرا',
      'كل يوم: 100 جديد و20 استرجاع، والباقي بلا حد',
      'الأسبوع الجاي من 4 لـ6: الاسترجاع القديم للدور X',
      'طلبات الليل أول',
      'ترتيب المصدر + الأقدم أول',
      'نطاق القيمة أول',
    ]);
  });

  it.each(RULE_TEMPLATES.map((t) => [t.key, t] as [RuleTemplate['key'], RuleTemplate]))('%s: validateRule accepts it, and it round-trips through applyChange on a sample desk', (key, template) => {
    expect(validateRule(template.build(INPUT)).ok).toBe(true);
    const made = templateRule(key, INPUT);
    expect(made.ok).toBe(true);
    if (!made.ok) return;
    const out = applyChange(state(), { kind: 'SAVE_RULE', rule: made.value.rule, assignment: made.value.assignment });
    expect(out.ok).toBe(true);
    if (out.ok) {
      expect(out.state.document.rules.map((r) => r.id)).toEqual(['tpl']);
      expect(out.state.document.assignments[0]).toMatchObject({ ruleId: 'tpl', userIds: ['a1'] });
    }
  });

  it('a template says nobody by itself: no assignment unless the caller names someone; an unknown key is refused', () => {
    const bare = templateRule('NIGHT_FIRST', { id: 'n1' });
    expect(bare.ok && bare.value.assignment).toBeUndefined();
    expect(templateRule('NOPE' as RuleTemplate['key'], { id: 'n1' }).ok).toBe(false);
    for (const t of RULE_TEMPLATES) expect(JSON.stringify(t.build(INPUT))).not.toMatch(/userIds|roleIds/);
  });
});

describe('each template resolves to what its sentence says', () => {
  const doc = (key: RuleTemplate['key'], input = INPUT): EngineDocument => {
    const made = templateRule(key, input);
    if (!made.ok) throw new Error(made.errorAr);
    const out = applyChange(state(), { kind: 'SAVE_RULE', rule: made.value.rule, assignment: made.value.assignment });
    if (!out.ok) throw new Error(out.conflicts[0].messageAr);
    return out.state.document;
  };
  const solve = (document: EngineDocument, who: AgentContext, m: ReturnType<typeof at>, runs = { tpl: { anchorDate: '2026-12-01' } }) => resolve({ document, base: BASE, queue: NEUTRAL_QUEUE, runs }, who, m);

  it('«اسحب 20 … بكرا الساعة 2»: only tomorrow from 14:00, returns and old winback, ends after 20 pulls', () => {
    const d = doc('WINBACK_RETURNS_TOMORROW');
    const a1 = ctx('a1', ['role-x']);
    expect(solve(d, a1, at('2026-12-01', 15)).buckets).toEqual(BASE.buckets);
    expect(solve(d, a1, at('2026-12-02', 13)).buckets).toEqual(BASE.buckets);
    const r = solve(d, a1, at('2026-12-02', 14));
    expect(r.buckets).toEqual(['RETURNS', 'WINBACK_OLD']);
    expect(r.filters.RETURNS).toEqual({ op: 'AND', items: [{ field: 'order.age', operator: 'gte', value: 4320 }] }); // an order condition stays the bucket's filter for the pull
    const spent = resolve({ document: d, base: BASE, queue: NEUTRAL_QUEUE, runs: { tpl: { anchorDate: '2026-12-01', uses: 20 } } }, a1, at('2026-12-02', 14));
    expect(spent.buckets).toEqual(BASE.buckets);
    expect(solve(d, ctx('a2', ['role-x']), at('2026-12-02', 14)).buckets).toEqual(BASE.buckets);
  });

  it('«كل يوم: 100 جديد و20 استرجاع، والباقي بلا حد»', () => {
    const r = solve(doc('DAILY_NUMBERS'), ctx('a1', ['role-x']), at('2026-12-03', 11));
    expect(r.caps.NEW).toEqual({ DAY: 100 });
    expect(r.caps.WINBACK_NEW).toEqual({ DAY: 20 });
    expect(r.caps.WINBACK_OLD).toEqual({ DAY: 20 });
    expect(r.caps.NO_ANSWER_DUE).toEqual({ DAY: 'UNLIMITED' });
    expect(r.caps.RETURNS).toEqual({ DAY: 'UNLIMITED' });
    expect(r.buckets).toContain('RETURNS');
  });

  it('«الأسبوع الجاي من 4 لـ6: الاسترجاع القديم للدور X»: next week only, inside the window, for the role only', () => {
    const d = doc('NEXT_WEEK_ROLE_WINBACK', { id: 'tpl', roleIds: ['role-x'] });
    const member = ctx('a2', ['role-x']);
    const outsider = ctx('a3', ['role-y']);
    expect(solve(d, member, at('2026-12-08', 16)).buckets).toEqual(['WINBACK_OLD', 'NEW']);
    expect(solve(d, member, at('2026-12-08', 18)).buckets).toEqual(BASE.buckets);
    expect(solve(d, member, at('2026-12-01', 16)).buckets).toEqual(BASE.buckets); // this week
    expect(solve(d, outsider, at('2026-12-08', 16)).buckets).toEqual(BASE.buckets);
  });

  it('«طلبات الليل أول», «ترتيب المصدر + الأقدم أول», «نطاق القيمة أول»: they order, and who is in does not change', () => {
    const night = solve(doc('NIGHT_FIRST'), ctx('a1', ['role-x']), at('2026-12-03', 11));
    expect(night.buckets).toEqual(BASE.buckets);
    expect(night.stack.NEW?.pieces[0]).toMatchObject({ piece: 'TIME_WINDOW', on: true, params: { from: '22:00', to: '06:00' } });
    const sources = solve(doc('SOURCE_THEN_OLDEST'), ctx('a1', ['role-x']), at('2026-12-03', 11));
    expect(sources.stack.NEW?.pieces.map((p) => p.piece)).toEqual(['SOURCE_RANK', 'OLDEST']);
    expect(sources.stack.NEW?.pieces[0].params).toEqual({ ranking: ['web', 'facebook'] });
    const value = solve(doc('VALUE_RANGE_FIRST'), ctx('a1', ['role-x']), at('2026-12-03', 11));
    expect(value.stack.NEW?.pieces[0]).toMatchObject({ piece: 'VALUE_RANGE_FIRST', params: { ranges: INPUT.ranges } });
    expect(value.buckets).toEqual(BASE.buckets);
  });
});
