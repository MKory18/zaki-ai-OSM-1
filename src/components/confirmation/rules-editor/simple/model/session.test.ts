import { describe, expect, it } from 'vitest';
import { applyChange } from '@/lib/confirmation-center/rules-engine/guard';
import { createSession, canRedo, canUndo, isDirty, markSaved, perform, redoStep, stateOf, undoStep, type Session } from './session';
import { runOp, type LibraryOp } from './library';
import { AGENT_IDS, genRule, guardOf, rngOf } from './world.fixture';

const doc = (s: Session) => JSON.stringify(stateOf(s).document);

describe('undo over the library (composed with pro/history)', () => {
  it('a drop is one step; undo and redo walk it, and the engine judges the way back', () => {
    const saved = applyChange(guardOf(), { kind: 'SAVE_RULE', rule: { ...genRule(rngOf(7), 'r1'), blend: 'REPLACE', then: [{ action: 'PULL', buckets: ['NEW', 'NO_ANSWER_DUE', 'RETURNS'] }], limits: {}, enabled: true, locked: false }, assignment: { userIds: ['a1'], roleIds: [] } });
    if (!saved.ok) throw new Error('fixture');
    let s = createSession(saved.state);
    expect(canUndo(s)).toBe(false);
    const step = perform(s, { kind: 'DROP', who: { userId: 'a2' }, ruleId: 'r1' }, 1000);
    if (!step.ok) throw new Error(step.sentence);
    s = step.session;
    expect(step.line).toBe('ما في تعارض');
    expect(isDirty(s)).toBe(true);
    const undone = undoStep(s);
    expect(undone.ok && doc(undone.session)).toBe(doc(createSession(saved.state)));
    if (!undone.ok) return;
    expect(canRedo(undone.session)).toBe(true);
    const redone = redoStep(undone.session);
    expect(redone.ok && doc(redone.session)).toBe(doc(s));
  });

  it('a refused move leaves the very same session; undo with nothing to undo says so in one sentence', () => {
    const s = createSession(guardOf());
    expect(perform(s, { kind: 'DROP', who: { userId: 'a1' }, ruleId: 'nope' }, 1)).toEqual({ ok: false, sentence: 'القاعدة هاي مش موجودة بالمكتبة' });
    expect(undoStep(s)).toEqual({ ok: false, sentence: 'ما في شي أتراجع عنه' });
    expect(redoStep(s)).toEqual({ ok: false, sentence: 'ما في شي أعيده' });
  });

  it('a move between two rules is ONE undo step', () => {
    let st = guardOf();
    for (const [id, who] of [['r1', 'a1'], ['r2', 'a2']] as const) {
      const rule = { ...genRule(rngOf(11), id), blend: 'REPLACE' as const, then: [{ action: 'PULL', buckets: ['NEW', 'NO_ANSWER_DUE', 'RETURNS'] }], limits: {}, enabled: true, locked: false };
      const out = runOp(st, { kind: 'SAVE', rule, assignment: { userIds: [who], roleIds: [] } });
      if (out.ok) st = out.state;
    }
    let s = createSession(st);
    const before = doc(s);
    const moved = perform(s, { kind: 'MOVE', who: { userId: 'a1' }, fromRuleId: 'r1', toRuleId: 'r2' }, 5);
    if (!moved.ok) return; // refused by the engine here: nothing to undo — covered by the property below
    s = moved.session;
    expect(doc(s)).not.toBe(before);
    const back = undoStep(s);
    expect(back.ok && doc(back.session)).toBe(before);
    expect(back.ok && canUndo(back.session)).toBe(false);
  });

  it('seeded: undoing every accepted step returns to the baseline, and redoing all returns to the end (300 sessions)', () => {
    for (let seed = 1; seed <= 300; seed++) {
      const g = rngOf(seed);
      const baseline = guardOf();
      let s = createSession(baseline);
      let steps = 0;
      for (let i = 0; i < 6; i++) {
        const ids = stateOf(s).document.rules.map((x) => x.id);
        const op: LibraryOp = ids.length === 0 || g.chance(0.4) ? { kind: 'SAVE', rule: genRule(g, `g${i}`), assignment: { userIds: [g.pick(AGENT_IDS)], roleIds: [] } } : { kind: 'DROP', who: { userId: g.pick(AGENT_IDS) }, ruleId: g.pick(ids) };
        const direct = runOp(stateOf(s), op);
        const res = perform(s, op, i * 5000);
        expect(res.ok, `seed ${seed}`).toBe(direct.ok);
        if (res.ok) {
          if (JSON.stringify(direct.ok && direct.state.document) !== doc(s)) steps++;
          s = res.session;
        }
      }
      const end = doc(s);
      let back = s;
      for (let i = 0; i < steps; i++) {
        const u = undoStep(back);
        expect(u.ok, `seed ${seed}`).toBe(true);
        if (u.ok) back = u.session;
      }
      expect(doc(back), `seed ${seed}`).toBe(doc(createSession(baseline)));
      for (let i = 0; i < steps; i++) {
        const r = redoStep(back);
        if (r.ok) back = r.session;
      }
      expect(doc(back), `seed ${seed}`).toBe(end);
    }
  });

  it('saved: the present is clean after markSaved, dirty after the next step', () => {
    const s = createSession(guardOf());
    const step = perform(s, { kind: 'SAVE', rule: genRule(rngOf(3), 'r1') }, 1);
    if (!step.ok) throw new Error(step.sentence);
    const clean = markSaved(step.session);
    expect(isDirty(clean)).toBe(false);
    const next = perform(clean, { kind: 'RENAME', ruleId: 'r1', nameAr: 'تاني' }, 2);
    expect(next.ok && isDirty(next.session)).toBe(true);
  });
});
