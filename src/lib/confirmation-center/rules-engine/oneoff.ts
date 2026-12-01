import type { EngineChange } from './guard';
import { validateRule, type Check, type EngineDocument, type End, type Limits, type Rule } from './model';

/**
 * ═══════════════════════════════════════════════════════════════════════
 * THE FOUR BUTTONS OF A ONE-OFF («قاعدة عابرة»), server side (RE2f) — pure: each turns a request into the ONE typed change the guard judges, or refuses in a
 * sentence. The door (`…/rules-engine`) carries them out through `saveEngine` → `applyChange`, so an extension that could create an overlap is refused like any save.
 *
 *   مدّدها          EXTEND_ONEOFF  a RUNNING one-off only: later date · more minutes · more orders, each only where the rule HAS that kind of end.
 *   خلّصها هلق      END_ONEOFF     a RUNNING one-off only: ended now, reason MANUAL. Ending returns the base, so it can never be refused by a conflict.
 *   خليها دايمة      KEEP_ONEOFF    a RUNNING one-off only: it stops being one — no `oneOff`, no `end`, no count limit — and so never ends.
 *   استعمليها تاني  REUSE_ONEOFF   an ENDED one-off only: a fresh rule (new id, a new end if given) from the same shape and the same people.
 *
 * RUNNING = a one-off with no persisted `endedAt`. A one-off whose end is only DUE (the ends job has not ticked yet) still reads RUNNING here — the pull has already
 * stopped honouring it, and extending it simply gives it more time.
 * ═══════════════════════════════════════════════════════════════════════
 */

export type OneOffEdit =
  | { kind: 'EXTEND_ONEOFF'; ruleId: string; byMinutes?: number; toDate?: string; byCount?: number }
  | { kind: 'END_ONEOFF'; ruleId: string }
  | { kind: 'KEEP_ONEOFF'; ruleId: string }
  | { kind: 'REUSE_ONEOFF'; ruleId: string; newId: string; nameAr?: string; end?: unknown };

const MAX_MINUTES = 525_600;
const bad = (field: string, errorAr: string): Check<never> => ({ ok: false, field, errorAr });
const ok = (value: EngineChange): Check<EngineChange> => ({ ok: true, value });
const isDate = (v: string): boolean => /^\d{4}-\d{2}-\d{2}$/.test(v) && new Date(`${v}T00:00:00Z`).toISOString().startsWith(v);
const isCount = (n: number | undefined): n is number => n !== undefined && Number.isInteger(n) && n >= 1 && n <= 1_000_000;

function extend(rule: Rule, edit: Extract<OneOffEdit, { kind: 'EXTEND_ONEOFF' }>): Check<EngineChange> {
  const given = [edit.byMinutes, edit.toDate, edit.byCount].filter((v) => v !== undefined).length;
  if (given === 0) return bad('change', 'قولي كم بدك تمدّديها: مدة أو تاريخ أو عدد.');
  const end: End = { ...rule.end };
  let limits: Limits = rule.limits;
  if (edit.byMinutes !== undefined) {
    if (end.durationMinutes === undefined) return bad('change.byMinutes', 'هاي القاعدة نهايتها مش بالمدة — مدّديها بتاريخ أو بعدد.');
    if (!Number.isInteger(edit.byMinutes) || edit.byMinutes < 1 || end.durationMinutes + edit.byMinutes > MAX_MINUTES) return bad('change.byMinutes', 'التمديد بالدقائق لازم يكون رقم صحيح والمدة كلها ما تزيد عن سنة.');
    end.durationMinutes += edit.byMinutes;
  }
  if (edit.toDate !== undefined) {
    if (end.at === undefined) return bad('change.toDate', 'هاي القاعدة نهايتها مش بتاريخ — مدّديها بمدة أو بعدد.');
    if (!isDate(edit.toDate)) return bad('change.toDate', 'التاريخ بشكل سنة-شهر-يوم.');
    if (edit.toDate <= end.at) return bad('change.toDate', 'التمديد لازم يكون لتاريخ بعد تاريخ النهاية الحالي.');
    end.at = edit.toDate;
  }
  if (edit.byCount !== undefined) {
    if (end.count === undefined && limits.count === undefined) return bad('change.byCount', 'هاي القاعدة نهايتها مش بعدد — مدّديها بمدة أو بتاريخ.');
    if (!isCount(edit.byCount)) return bad('change.byCount', 'التمديد بالعدد لازم يكون رقم صحيح موجب.');
    if (end.count !== undefined) end.count += edit.byCount;
    if (limits.count !== undefined) limits = { ...limits, count: limits.count + edit.byCount };
  }
  const merged = validateRule({ ...rule, end, limits });
  return merged.ok ? ok({ kind: 'EDIT_RULE', ruleId: rule.id, patch: { end, limits } }) : bad(`change.${merged.field}`, merged.errorAr);
}

function reuse(rule: Rule, edit: Extract<OneOffEdit, { kind: 'REUSE_ONEOFF' }>, document: EngineDocument, today: string): Check<EngineChange> {
  if (document.rules.some((r) => r.id === edit.newId)) return bad('change.newId', 'المعرّف مستخدم لقاعدة ثانية.');
  const fresh: Record<string, unknown> = { ...rule, id: edit.newId, nameAr: edit.nameAr ?? `${rule.nameAr} (من جديد)`, enabled: true, locked: false, end: edit.end ?? rule.end };
  for (const life of ['endedAt', 'endReason', 'startedAt']) delete fresh[life];
  const checked = validateRule(fresh);
  if (!checked.ok) return bad(`change.${checked.field}`, checked.errorAr);
  if (edit.end === undefined && checked.value.end?.at !== undefined && checked.value.end.at < today) return bad('change.end', 'تاريخ نهاية القاعدة القديمة فات — حدّدي نهاية جديدة للنسخة.');
  const assignment = document.assignments.find((a) => a.ruleId === rule.id);
  return ok({ kind: 'SAVE_RULE', rule: checked.value, assignment: assignment && { userIds: assignment.userIds, roleIds: assignment.roleIds } });
}

/**
 * The typed change a one-off button means, against the document as stored now. `now` is the injected instant; `today` is the store's local date (`YYYY-MM-DD`) —
 * only «استعمليها تاني» reads it, to refuse a copy whose date has already passed.
 */
export function oneOffChange(document: EngineDocument, edit: OneOffEdit, now: Date, today: string = now.toISOString().slice(0, 10)): Check<EngineChange> {
  const rule = document.rules.find((r) => r.id === edit.ruleId);
  if (!rule) return bad('change.ruleId', 'القاعدة مش موجودة.');
  if (!rule.oneOff) return bad('change.ruleId', 'هاي مش قاعدة عابرة.');
  const ended = rule.endedAt !== undefined;
  if (edit.kind === 'REUSE_ONEOFF') return ended ? reuse(rule, edit, document, today) : bad('change.ruleId', 'القاعدة لسا شغّالة — بتنعاد استعمالها بعد ما تنتهي.');
  if (ended) return bad('change.ruleId', 'القاعدة العابرة انتهت — استعمليها من جديد بدل ما تمدّديها.');
  switch (edit.kind) {
    case 'EXTEND_ONEOFF':
      return extend(rule, edit);
    case 'END_ONEOFF':
      return ok({ kind: 'EDIT_RULE', ruleId: rule.id, patch: { endedAt: now.toISOString(), endReason: 'MANUAL' } });
    case 'KEEP_ONEOFF': {
      const limits: Limits = { ...rule.limits };
      delete limits.count;
      return ok({ kind: 'EDIT_RULE', ruleId: rule.id, patch: { oneOff: false, end: null, limits, startedAt: undefined } });
    }
  }
}
