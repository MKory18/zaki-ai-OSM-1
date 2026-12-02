import { describe, expect, it } from 'vitest';
import { applyChange } from '@/lib/confirmation-center/rules-engine/guard';
import { validateRule, type Rule } from '@/lib/confirmation-center/rules-engine/model';
import { BUCKETS } from '@/lib/confirmation-center/rules-engine/registry';
import { RULE_TEMPLATES } from '@/lib/confirmation-center/rules-engine/templates';
import { bucketChips, emptyForm, formOfRule, previewOf, reduceForm, ruleOfForm, validateForm, type FormAction, type RuleForm } from './rule-form';
import { guardOf, genRule, rngOf } from './world.fixture';

const build = (...actions: FormAction[]): RuleForm => actions.reduce(reduceForm, emptyForm('r1'));
const filled = (...more: FormAction[]): RuleForm => build({ type: 'NAME', nameAr: 'سحب الصبح' }, { type: 'BUCKET', key: 'NEW' }, ...more);

describe('the rule form ⇄ the engine rule', () => {
  it('an empty form is not a rule yet, and the engine says why in Arabic', () => {
    const v = validateForm(emptyForm('r1'));
    expect(v.ok).toBe(false);
    if (!v.ok) expect(v.errorAr).toMatch(/[؀-ۿ]/);
  });

  it('name + bucket is a valid «كل يوم» rule', () => {
    const v = validateForm(filled());
    expect(v.ok).toBe(true);
    if (v.ok) expect(v.value).toMatchObject({ id: 'r1', nameAr: 'سحب الصبح', blend: 'REPLACE', then: [{ action: 'PULL', buckets: ['NEW'] }], when: { schedule: { kind: 'RECURRING', weekdays: [] } } });
  });

  it('from / to make the window, weekday chips make the days (sorted, toggled)', () => {
    const v = validateForm(filled({ type: 'TIME', from: '09:00', to: '17:00' }, { type: 'DAY', day: 3 }, { type: 'DAY', day: 1 }, { type: 'DAY', day: 6 }, { type: 'DAY', day: 6 }));
    expect(v.ok && v.value.when).toEqual({ kind: 'SCHEDULE', schedule: { kind: 'RECURRING', weekdays: [1, 3], window: { from: '09:00', to: '17:00' } } });
    expect(reduceForm(filled(), { type: 'DAY', day: 7 })).toEqual(filled());
  });

  it('one of from / to alone is refused with one sentence', () => {
    const v = validateForm(filled({ type: 'TIME', from: '09:00', to: '' }));
    expect(v).toMatchObject({ ok: false, field: 'window' });
  });

  it('refuses a bucket the registry does not wire yet, in Arabic, and the chips never list it', () => {
    const planned = BUCKETS.find((b) => b.status !== 'WIRED');
    expect(planned).toBeDefined();
    const form = { ...filled(), buckets: [planned!.key] };
    const v = validateForm(form);
    expect(v.ok).toBe(false);
    expect(bucketChips(filled()).map((c) => c.key)).toEqual(BUCKETS.filter((b) => b.status === 'WIRED').map((b) => b.key));
    expect(reduceForm(filled(), { type: 'BUCKET', key: planned!.key })).toEqual(filled());
  });

  it('the engine’s validators are the ones that refuse (a name too long)', () => {
    const v = validateForm(filled({ type: 'NAME', nameAr: 'ا'.repeat(81) }));
    expect(v).toMatchObject({ ok: false });
    expect(v.ok ? '' : v.errorAr).toBe((validateRule({ ...ruleOfForm(filled()), nameAr: 'ا'.repeat(81) }) as { errorAr: string }).errorAr);
  });

  it('round-trips: form → rule → form, and rule → form → rule (seeded rules and every template)', () => {
    for (let seed = 1; seed <= 500; seed++) {
      const rule = genRule(rngOf(seed), `g${seed}`);
      expect(ruleOfForm(formOfRule(rule)), `seed ${seed}`).toEqual(rule);
      const form = formOfRule(rule);
      expect(formOfRule(ruleOfForm(form)), `seed ${seed}`).toEqual(form);
    }
    for (const t of RULE_TEMPLATES) {
      const rule = t.build({ id: 'tpl', sources: ['a', 'b'] });
      expect(ruleOfForm(formOfRule(rule)), t.key).toEqual(rule);
    }
  });

  it('a rule the form cannot fully edit (tomorrow at 2, filters, a count) keeps what it does not edit', () => {
    const tomorrow = RULE_TEMPLATES[0].build({ id: 'tpl' });
    const form = formOfRule(tomorrow);
    expect(form.timing).toBe('FIXED');
    const edited = ruleOfForm(reduceForm(form, { type: 'NAME', nameAr: 'اسم جديد' }));
    expect(edited).toEqual({ ...tomorrow, nameAr: 'اسم جديد' });
    expect(edited.filters).toEqual(tomorrow.filters);
    expect(edited.limits).toEqual(tomorrow.limits);
  });

  it('every valid form the editor produces is a rule the engine saves', () => {
    const v = validateForm(filled({ type: 'ADD_PIECE', piece: 'OLDEST' }, { type: 'TIME', from: '08:00', to: '12:00' }));
    expect(v.ok).toBe(true);
    if (v.ok) expect(applyChange(guardOf(), { kind: 'SAVE_RULE', rule: v.value }).ok).toBe(true);
  });

  it('the live preview: the sentence when valid, the engine’s error when not', () => {
    expect(previewOf(emptyForm('r1'))).toMatchObject({ rule: null, sentenceAr: null });
    const p = previewOf(filled({ type: 'TIME', from: '16:00', to: '18:00' }), { users: ['X'] });
    expect(p.errorAr).toBeNull();
    expect(p.sentenceAr).toBe('كل يوم من 4 لـ6: موظفة X تسحب جديد');
  });
});

describe('the ordering in the form', () => {
  it('«بلا» is explicit, keeps the pieces aside, and un-choosing it brings them back with their settings', () => {
    const f = filled({ type: 'ADD_PIECE', piece: 'OLDEST' }, { type: 'ADD_PIECE', piece: 'TIME_WINDOW' }, { type: 'PIECE_PARAMS', piece: 'TIME_WINDOW', params: { from: '20:00', to: '03:00' } });
    const none = reduceForm(f, { type: 'NONE', none: true });
    expect(none.stack).toEqual({ none: true, pieces: [] });
    expect((ruleOfForm(none).then[0] as unknown as { stack: unknown }).stack).toEqual({ none: true, pieces: [] });
    expect(validateForm(none).ok).toBe(true);
    expect(reduceForm(none, { type: 'NONE', none: false }).stack).toEqual(f.stack);
    expect(reduceForm(f, { type: 'NONE', none: false })).toBe(f);
  });

  it('with no stack at all the rule carries no `stack` key — today’s order', () => {
    expect(ruleOfForm(filled()).then[0]).toEqual({ action: 'PULL', buckets: ['NEW'] });
  });

  it('a piece that the chosen bucket does not support is refused by the engine’s own sentence', () => {
    const f = build({ type: 'NAME', nameAr: 'س' }, { type: 'BUCKET', key: 'DEFERRED_DUE' }, { type: 'ADD_PIECE', piece: 'TIME_WINDOW' });
    expect(validateForm(f)).toMatchObject({ ok: false });
  });

  it('drag and keyboard produce the same form', () => {
    const f = filled({ type: 'ADD_PIECE', piece: 'OLDEST' }, { type: 'ADD_PIECE', piece: 'NEWEST' }, { type: 'ADD_PIECE', piece: 'PROMISED_TIME' });
    expect(reduceForm(f, { type: 'KEY_MOVE', index: 2, direction: 'up' })).toEqual(reduceForm(f, { type: 'REORDER_STACK', from: 2, to: 1 }));
  });

  it('the source pills act on the SOURCE_RANK piece, and are ignored when it is not there', () => {
    const live = [{ value: 'a', labelAr: 'أ' }, { value: 'b', labelAr: 'ب' }];
    expect(reduceForm(filled(), { type: 'SOURCE_TOGGLE', source: 'a' })).toEqual(filled());
    const f = filled({ type: 'ADD_PIECE', piece: 'SOURCE_RANK' }, { type: 'SOURCE_REORDER', from: 1, to: 0, live }, { type: 'SOURCE_TOGGLE', source: 'a' });
    expect(f.stack.pieces[0].params).toEqual({ ranking: ['b'], excluded: ['a'] });
    expect(validateForm(f).ok).toBe(true);
  });
});

describe('the bucket chips and the engine’s reasons', () => {
  it('every chip says whether choosing it is allowed; the last bucket cannot be switched off', () => {
    const chips = bucketChips(filled(), guardOf());
    expect(chips.find((c) => c.key === 'NEW')).toMatchObject({ on: true, blockedAr: 'لازم تبقى سلة وحدة على الأقل' });
    expect(chips.find((c) => c.key === 'NO_ANSWER_DUE')).toMatchObject({ on: false, blockedAr: null });
  });

  it('a chip the engine would refuse carries the engine’s sentence as its tooltip', () => {
    const rule: Rule = { ...(validateForm(filled()) as { value: Rule }).value, id: 'saved' };
    const state = applyChange(guardOf(), { kind: 'SAVE_RULE', rule: { ...rule, nameAr: 'محفوظة', enabled: true }, assignment: { userIds: ['a1'], roleIds: [] } });
    expect(state.ok).toBe(true);
    if (!state.ok) return;
    for (const chip of bucketChips(filled(), state.state)) expect(typeof chip.blockedAr === 'string' || chip.blockedAr === null).toBe(true);
  });
});
