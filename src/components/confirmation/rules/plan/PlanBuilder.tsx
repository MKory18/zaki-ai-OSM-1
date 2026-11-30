'use client';

import React from 'react';
import { RiArrowDownLine, RiArrowUpLine, RiDeleteBinLine, RiLockLine } from '@remixicon/react';
import { Button } from '@/components/ui/Button';
import { IconButton } from '@/components/ui/IconButton';
import { Input, Select } from '@/components/ui/Input';
import { AFTER_LAST_AR, FIRST_ATTEMPT_AR, WHEN_KIND_AR, attemptLine, attemptsOf, dayLabel, moveAttempt, nextAttempt, planLine, whenOfKind, whoOptions, type AttemptWhen, type AttemptWho, type NoAnswerPlan, type PlanAttempt, type PlanConflict, type PlanRanges } from './plan-words';

const numberOf = (v: string) => (v.trim() === '' ? NaN : Number(v));
const shown = (n: number) => (Number.isNaN(n) ? '' : n);

function Conflicts({ items }: { items: readonly PlanConflict[] }) {
  if (items.length === 0) return null;
  return (
    <ul className="space-y-1" role="alert" data-conflicts>
      {items.map((c, i) => (
        <li key={`${c.code}-${i}`} className="text-note text-[var(--sys-destructive)]">
          <span className="font-bold">{c.scopeAr}</span>
          {' — '}
          {c.messageAr}
        </li>
      ))}
    </ul>
  );
}

/**
 * THE NO-ANSWER PLAN, ATTEMPT BY ATTEMPT (2 to 7). Controlled: the plan comes in, every edit goes out through `onChange`, and
 * the server validator's conflicts come in beside it and are shown next to the row they name. It judges nothing itself — a
 * number it does not like is still a number it sends; the server's sentence says why it cannot be saved.
 */
export function PlanBuilder({
  value,
  ranges,
  conflicts = [],
  onChange,
  canEdit = true,
}: {
  value: NoAnswerPlan;
  /** The server's limits (`view.ranges`), shown in the labels. */
  ranges: PlanRanges;
  conflicts?: readonly PlanConflict[];
  onChange: (plan: NoAnswerPlan) => void;
  canEdit?: boolean;
}) {
  const R = ranges;
  const { attempts } = value;
  const locked = !canEdit;
  const set = (patch: Partial<NoAnswerPlan>) => onChange({ ...value, ...patch });
  const edit = (i: number, patch: Partial<PlanAttempt>) => set({ attempts: attempts.map((a, j) => (j === i ? { ...a, ...patch } : a)) });

  const named = conflicts.map((c) => ({ c, rows: attemptsOf(c, attempts.length) }));
  const forRow = (n: number) => named.filter((x) => x.rows.includes(n)).map((x) => x.c);
  const forPlan = named.filter((x) => x.rows.length === 0).map((x) => x.c);

  return (
    <div className="min-w-0 space-y-3" data-plan-builder>
      <p className="break-words text-sm font-medium text-[var(--sys-heading)]" data-plan-line>
        {planLine(value)}
      </p>
      <Conflicts items={forPlan} />

      <ol className="space-y-2">
        <li className="flex min-h-11 items-center gap-2 rounded-lg border border-[var(--sys-border)] p-3" data-attempt={1}>
          <RiLockLine className="h-4 w-4 shrink-0 text-[var(--sys-muted-foreground)]" aria-hidden />
          <span className="min-w-0">
            <span className="block text-sm font-semibold text-[var(--sys-heading)]">المحاولة 1</span>
            <span className="block break-words text-note text-[var(--sys-muted-foreground)]">{FIRST_ATTEMPT_AR}</span>
          </span>
        </li>

        {attempts.map((a, i) => {
          const n = i + 2;
          const mine = forRow(n);
          return (
            <li key={i} className={`min-w-0 space-y-2 rounded-lg border p-3 ${mine.length ? 'border-[var(--sys-destructive)]' : 'border-[var(--sys-border)]'}`} data-attempt={n}>
              <div className="flex items-center gap-1">
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-semibold text-[var(--sys-heading)]">{`المحاولة ${n}`}</span>
                  <span className="block break-words text-note text-[var(--sys-muted-foreground)]" data-attempt-line>
                    {attemptLine(a)}
                  </span>
                </span>
                {canEdit && (
                  <>
                    <IconButton label={`فوّت المحاولة ${n} لفوق`} size="lg" disabled={i === 0} onClick={() => set({ attempts: moveAttempt(attempts, i, i - 1) })}>
                      <RiArrowUpLine className="h-4 w-4" />
                    </IconButton>
                    <IconButton label={`نزّل المحاولة ${n} لتحت`} size="lg" disabled={i === attempts.length - 1} onClick={() => set({ attempts: moveAttempt(attempts, i, i + 1) })}>
                      <RiArrowDownLine className="h-4 w-4" />
                    </IconButton>
                    {attempts.length > R.planAttempts.min && (
                      <IconButton label={`شيل المحاولة ${n}`} size="lg" onClick={() => set({ attempts: attempts.filter((_, j) => j !== i) })}>
                        <RiDeleteBinLine className="h-4 w-4" />
                      </IconButton>
                    )}
                  </>
                )}
              </div>

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <Select
                  label="أي يوم"
                  value={String(a.day)}
                  disabled={locked}
                  onChange={(e) => edit(i, { day: Number(e.target.value) })}
                  options={Array.from({ length: R.planDay.max - R.planDay.min + 1 }, (_, d) => ({ value: String(d + R.planDay.min), label: dayLabel(d + R.planDay.min) }))}
                />
                <Select
                  label="إيمتى"
                  value={a.when.kind}
                  disabled={locked}
                  onChange={(e) => edit(i, { when: whenOfKind(e.target.value as AttemptWhen['kind'], a.when) })}
                  options={(Object.keys(WHEN_KIND_AR) as AttemptWhen['kind'][]).map((k) => ({ value: k, label: WHEN_KIND_AR[k] }))}
                />
                {a.when.kind === 'AFTER' && (
                  <Input
                    label={`بعد كم دقيقة (${R.afterMinutes.min}–${R.afterMinutes.max})`}
                    type="number"
                    inputMode="numeric"
                    disabled={locked}
                    value={shown(a.when.minutes)}
                    onChange={(e) => edit(i, { when: { kind: 'AFTER', minutes: numberOf(e.target.value) } })}
                  />
                )}
                {a.when.kind === 'AT' && <Input label="الساعة" type="time" disabled={locked} value={a.when.time} onChange={(e) => edit(i, { when: { kind: 'AT', time: e.target.value } })} />}
                <Select label="مين بيتصل" value={a.who} disabled={locked} onChange={(e) => edit(i, { who: e.target.value as AttemptWho })} options={whoOptions(a.who)} />
              </div>
              <Conflicts items={mine} />
            </li>
          );
        })}
      </ol>

      {canEdit && attempts.length < R.planAttempts.max && (
        <Button variant="secondary" size="lg" onClick={() => set({ attempts: [...attempts, nextAttempt(attempts)] })}>
          زيد محاولة
        </Button>
      )}

      <Input
        label={`أقل فاصل بين محاولتين بالدقايق (${R.minGapMinutes.min}–${R.minGapMinutes.max})`}
        type="number"
        inputMode="numeric"
        disabled={locked}
        value={shown(value.minGapMinutes)}
        onChange={(e) => set({ minGapMinutes: numberOf(e.target.value) })}
        helperText="المحاولة اللي أقرب من هيك بتتأخر لأول وقت بيصح."
      />
      <p className="text-note text-[var(--sys-muted-foreground)]">{AFTER_LAST_AR}</p>
    </div>
  );
}
