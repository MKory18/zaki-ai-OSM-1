/*
 * THE SHAPES BELOW ARE THE SERVER MODEL'S (`settings-model.ts`), WRITTEN OUT HERE ON PURPOSE: a component may not import the
 * rules model (settings-model.test.ts holds that door), so the plan comes in by shape and the ranges come in as a prop.
 */
export type AttemptWho = 'SAME' | 'NEXT' | 'SECOND_NEXT' | 'ANY';
export type AttemptWhen = { kind: 'HANDLER_HOUR' } | { kind: 'AFTER'; minutes: number } | { kind: 'AT'; time: string };
export interface PlanAttempt {
  day: number;
  when: AttemptWhen;
  who: AttemptWho;
}
export interface NoAnswerPlan {
  minGapMinutes: number;
  attempts: PlanAttempt[];
}
interface Range {
  min: number;
  max: number;
}
/** The server's limits, said to the owner in the labels. They are shown, never enforced here. */
export interface PlanRanges {
  planAttempts: Range;
  planDay: Range;
  minGapMinutes: Range;
  afterMinutes: Range;
}

const ATTEMPT_WHO: readonly AttemptWho[] = ['SAME', 'NEXT', 'SECOND_NEXT', 'ANY'];
const ATTEMPT_WHO_AR: Record<AttemptWho, string> = { SAME: 'نفس الموظفة اللي سحبت', NEXT: 'اللي بعدها بالدور', SECOND_NEXT: 'اللي بعدها بتنتين', ANY: 'أي موظفة' };

/**
 * THE PLAN BUILDER'S WORDS AND ITS PURE EDITS. Nothing here judges a number or a time: whether the plan may be saved is the
 * server validator's answer, and this file only says the draft back and moves its rows.
 */

/** A conflict as the server validator sends it. `attempts` (numbers as the owner reads them: 2…7) is optional; without it the row is read from the sentence. */
export interface PlanConflict {
  code: string;
  scopeAr: string;
  messageAr: string;
  attempts?: readonly number[];
}

export const FIRST_ATTEMPT_AR = 'عند السحب، عند الموظفة اللي سحبت. ثابتة.';
export const AFTER_LAST_AR = 'بعد آخر محاولة الطلب بينسكّر لحاله ويروح على «ملغاة سابقاً».';

export const WHEN_KIND_AR: Record<AttemptWhen['kind'], string> = {
  HANDLER_HOUR: 'بساعة «لا رد» عند اللي إلها',
  AFTER: 'بعد دقايق من اللي قبلها',
  AT: 'بساعة محددة',
};

/** The three the owner picks from; «أي موظفة» (today's plans carry it) is listed only on the row that already holds it. */
export const whoOptions = (current: AttemptWho): { value: AttemptWho; label: string }[] =>
  ATTEMPT_WHO.filter((v) => v !== 'ANY' || current === 'ANY').map((value) => ({ value, label: ATTEMPT_WHO_AR[value] }));

export const dayLabel = (day: number) => (day === 1 ? 'نفس يوم السحب' : `اليوم ${day}`);

const countAr = (n: number, one: string, two: string, many: string) => (n === 1 ? one : n === 2 ? two : `${n} ${many}`);

const whenShort = (w: AttemptWhen) => (w.kind === 'HANDLER_HOUR' ? 'بساعة «لا رد»' : w.kind === 'AFTER' ? `بعد ${w.minutes} دقيقة` : `الساعة ${w.time}`);
const whoShort = (who: AttemptWho) => ATTEMPT_WHO_AR[who];

/** One row said in one line: «اليوم 2 · بساعة «لا رد» · اللي بعدها بالدور». */
export const attemptLine = (a: PlanAttempt) => `${dayLabel(a.day)} · ${whenShort(a.when)} · ${whoShort(a.who)}`;

/** The whole plan in one line: «3 محاولات على يومين · أقل فاصل 60 دقيقة». */
export function planLine(plan: NoAnswerPlan): string {
  const days = Math.max(1, ...plan.attempts.map((a) => a.day));
  const gap = plan.minGapMinutes > 0 ? `أقل فاصل ${plan.minGapMinutes} دقيقة` : 'بلا حد أدنى للفاصل';
  return `${countAr(plan.attempts.length + 1, 'محاولة', 'محاولتين', 'محاولات')} على ${countAr(days, 'يوم', 'يومين', 'أيام')} · ${gap}`;
}

/** Which attempts (2…7) a conflict speaks of: the server's own `attempts`, else every «المحاولة n» in its sentence. Empty = the plan as a whole. */
export function attemptsOf(c: PlanConflict, planLength: number): number[] {
  const named = c.attempts ?? [...c.messageAr.matchAll(/المحاولة\s*(\d+)/g)].map((m) => Number(m[1]));
  return [...new Set(named)].filter((n) => n >= 2 && n <= planLength + 1);
}

export const moveAttempt = (attempts: PlanAttempt[], from: number, to: number): PlanAttempt[] => {
  if (to < 0 || to >= attempts.length || from === to) return attempts;
  const next = attempts.slice();
  next.splice(to, 0, ...next.splice(from, 1));
  return next;
};

/** A change of «when»'s kind starts from a value the server accepts, so a row is never half a value. */
export const whenOfKind = (kind: AttemptWhen['kind'], was: AttemptWhen): AttemptWhen =>
  kind === 'HANDLER_HOUR' ? { kind } : kind === 'AFTER' ? { kind, minutes: was.kind === 'AFTER' ? was.minutes : 60 } : { kind, time: was.kind === 'AT' ? was.time : '18:00' };

/** The row «زيد محاولة» adds: the day and the person of the last one, two hours after it. */
export const nextAttempt = (attempts: readonly PlanAttempt[]): PlanAttempt => {
  const last = attempts[attempts.length - 1];
  return { day: last?.day ?? 1, when: { kind: 'AFTER', minutes: 120 }, who: last?.who ?? 'ANY' };
};
