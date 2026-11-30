// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import React from 'react';
import { PlanBuilder as Builder } from './PlanBuilder';
import { attemptsOf, moveAttempt, planLine, type NoAnswerPlan, type PlanRanges } from './plan-words';

const RANGES: PlanRanges = { planAttempts: { min: 1, max: 6 }, planDay: { min: 1, max: 7 }, minGapMinutes: { min: 0, max: 720 }, afterMinutes: { min: 5, max: 1440 } };
const PlanBuilder = (p: Omit<React.ComponentProps<typeof Builder>, 'ranges'>) => <Builder ranges={RANGES} {...p} />;

/**
 * THE NO-ANSWER PLAN BUILDER — what it must do, said by pressing it.
 *
 *   · attempt 1 is shown, locked, and has no controls;
 *   · the summary is one line and follows the draft;
 *   · add / remove / reorder send a whole plan out and never past 2…7 attempts;
 *   · a change of «when» starts from a value the server accepts;
 *   · a server conflict shows beside the row it names, with its scope; one that names no row shows on the plan;
 *   · it never judges: a number outside the range is still sent, and only the server's sentence refuses it.
 *
 * THE OWNER'S EXAMPLE (3 attempts over 2 days: #2 the same day in her no-answer hour, #3 the next day by the next agent) is a
 * fixture here and nowhere else — it is not a default of the component.
 */

const OWNERS_EXAMPLE: NoAnswerPlan = {
  minGapMinutes: 60,
  attempts: [
    { day: 1, when: { kind: 'HANDLER_HOUR' }, who: 'SAME' },
    { day: 2, when: { kind: 'HANDLER_HOUR' }, who: 'NEXT' },
  ],
};

afterEach(cleanup);

const row = (n: number) => document.querySelector(`[data-attempt="${n}"]`) as HTMLElement;

describe('the plan builder', () => {
  it('shows attempt 1 locked, and the summary of the owner\'s example in one line', () => {
    render(<PlanBuilder value={OWNERS_EXAMPLE} onChange={() => {}} />);
    expect(within(row(1)).queryAllByRole('button')).toHaveLength(0);
    expect(within(row(1)).queryAllByRole('combobox')).toHaveLength(0);
    expect(document.querySelector('[data-plan-line]')!.textContent).toBe('3 محاولات على يومين · أقل فاصل 60 دقيقة');
    expect(row(2).querySelector('[data-attempt-line]')!.textContent).toBe('نفس يوم السحب · بساعة «لا رد» · نفس الموظفة اللي سحبت');
    expect(row(3).querySelector('[data-attempt-line]')!.textContent).toContain('اللي بعدها بالدور');
  });

  it('says 2 attempts and 1 day with the right words', () => {
    expect(planLine({ minGapMinutes: 0, attempts: [{ day: 1, when: { kind: 'AFTER', minutes: 30 }, who: 'SAME' }] })).toBe('محاولتين على يوم · بلا حد أدنى للفاصل');
  });

  it('adds a row up to 7 attempts and then offers no more; removes down to 2', () => {
    const onChange = vi.fn();
    const six: NoAnswerPlan = { minGapMinutes: 0, attempts: Array.from({ length: 5 }, () => ({ day: 1, when: { kind: 'AFTER', minutes: 60 }, who: 'SAME' as const })) };
    const { rerender } = render(<PlanBuilder value={six} onChange={onChange} />);
    fireEvent.click(screen.getByRole('button', { name: 'زيد محاولة' }));
    expect(onChange.mock.calls[0][0].attempts).toHaveLength(6);
    rerender(<PlanBuilder value={{ ...six, attempts: [...six.attempts, six.attempts[0]] }} onChange={onChange} />);
    expect(screen.queryByRole('button', { name: 'زيد محاولة' })).toBeNull();

    rerender(<PlanBuilder value={{ minGapMinutes: 0, attempts: [six.attempts[0]] }} onChange={onChange} />);
    expect(screen.queryByRole('button', { name: /شيل المحاولة/ })).toBeNull();
    rerender(<PlanBuilder value={OWNERS_EXAMPLE} onChange={onChange} />);
    fireEvent.click(screen.getByRole('button', { name: 'شيل المحاولة 2' }));
    expect(onChange.mock.calls.at(-1)![0].attempts).toEqual([OWNERS_EXAMPLE.attempts[1]]);
  });

  it('reorders: the first row cannot go up, the last cannot go down', () => {
    const onChange = vi.fn();
    render(<PlanBuilder value={OWNERS_EXAMPLE} onChange={onChange} />);
    expect((screen.getByRole('button', { name: 'فوّت المحاولة 2 لفوق' }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole('button', { name: 'نزّل المحاولة 3 لتحت' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'نزّل المحاولة 2 لتحت' }));
    expect(onChange.mock.calls[0][0].attempts).toEqual([...OWNERS_EXAMPLE.attempts].reverse());
    expect(moveAttempt(OWNERS_EXAMPLE.attempts, 0, 5)).toBe(OWNERS_EXAMPLE.attempts);
  });

  it('starts a changed «when» from a value the server accepts, and sends the gap as typed', () => {
    const onChange = vi.fn();
    render(<PlanBuilder value={OWNERS_EXAMPLE} onChange={onChange} />);
    fireEvent.change(within(row(2)).getByLabelText('إيمتى'), { target: { value: 'AFTER' } });
    expect(onChange.mock.calls[0][0].attempts[0].when).toEqual({ kind: 'AFTER', minutes: 60 });
    fireEvent.change(within(row(2)).getByLabelText('إيمتى'), { target: { value: 'AT' } });
    expect(onChange.mock.calls[1][0].attempts[0].when).toEqual({ kind: 'AT', time: '18:00' });
    fireEvent.change(screen.getByLabelText(/أقل فاصل بين محاولتين/), { target: { value: '9999' } });
    expect(onChange.mock.calls[2][0].minGapMinutes).toBe(9999);
  });

  it('shows a conflict beside the row it names, with its scope, and a general one on the plan', () => {
    const conflicts = [
      { code: 'PLAN_DAY_BACKWARDS', scopeAr: 'عامة', messageAr: 'المحاولة 3 يومها قبل المحاولة 2. رتّب الأيام.' },
      { code: 'PLAN_HANDLER_HOUR_WITHOUT_HOURS', scopeAr: 'عامة', messageAr: 'ساعات «لا رد» الإجبارية مطفية.' },
    ];
    render(<PlanBuilder value={OWNERS_EXAMPLE} conflicts={conflicts} onChange={() => {}} />);
    expect(within(row(2)).getByText(/المحاولة 3 يومها قبل المحاولة 2/)).toBeTruthy();
    expect(within(row(3)).getByText(/المحاولة 3 يومها قبل المحاولة 2/)).toBeTruthy();
    expect(within(row(3)).getByText('عامة')).toBeTruthy();
    expect(within(row(1)).queryByRole('alert')).toBeNull();
    const onPlan = Array.from(document.querySelectorAll('[data-plan-builder] > [data-conflicts]')).map((e) => e.textContent);
    expect(onPlan).toEqual(['عامة — ساعات «لا رد» الإجبارية مطفية.']);
  });

  it('reads the row from the server\'s own `attempts` before the sentence, and ignores rows that do not exist', () => {
    expect(attemptsOf({ code: 'X', scopeAr: 'عامة', messageAr: 'المحاولة 2', attempts: [3] }, 2)).toEqual([3]);
    expect(attemptsOf({ code: 'X', scopeAr: 'عامة', messageAr: 'المحاولة 1 والمحاولة 7' }, 2)).toEqual([]);
  });

  it('is read-only without the right to edit: no controls to change the shape, every field disabled', () => {
    render(<PlanBuilder value={OWNERS_EXAMPLE} canEdit={false} onChange={() => {}} />);
    expect(screen.queryByRole('button')).toBeNull();
    for (const field of screen.getAllByRole('combobox')) expect((field as HTMLSelectElement).disabled).toBe(true);
    expect((screen.getByLabelText(/أقل فاصل بين محاولتين/) as HTMLInputElement).disabled).toBe(true);
  });
});
