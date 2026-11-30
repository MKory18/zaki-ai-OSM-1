// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import React from 'react';
import { PullBar } from './PullBar';

/** While a call is owed the fixed bar holds ONE short line (the server's sentence) and the caps in one line — so «اتصال» is not hidden behind it on a phone. */
afterEach(cleanup);

const MESSAGE = 'سجّل محاولة اتصال على الطلب ORD-1 قبل سحب طلب جديد.';
const queue = {
  pulling: false,
  error: null,
  lastRefusal: { current: null },
  pull: vi.fn(),
  reload: vi.fn(),
  data: {
    canPull: false,
    waiting: 3,
    owned: { total: 1, withoutAttempt: 1, heldForHer: 0 },
    caps: { total: 8, withoutAttempt: 3 },
    refusal: { code: 'UNTOUCHED_ORDER', message: MESSAGE, orderId: 'o1', orderNumber: 'ORD-1' },
  },
} as never;
const bar = (owed: boolean) => (
  <PullBar
    queue={queue}
    canPull
    myDay={null}
    handCount={1}
    onPulled={() => {}}
    onShowOrder={() => {}}
    workFirst={owed ? { count: 1, first: { id: 'o1' }, button: 'اسحب طلب جديد — خلّصي اللي فوق أول' } : null}
    onWorkFirst={() => {}}
  />
);

describe('PullBar while a call is owed', () => {
  it('is the button alone: no second sentence, no caps line, the sentence is the button title', () => {
    const { container } = render(bar(true));
    expect(screen.queryByText(MESSAGE)).toBeNull();
    expect(screen.queryByText(/وسجّلي محاولة/)).toBeNull();
    expect(container.querySelectorAll('button').length).toBe(1);
    expect(container.querySelector('[data-caps]')).toBeNull();
    expect(container.querySelector('button')!.getAttribute('title')).toBe(MESSAGE);
  });
  it('keeps the three caps in one line when no call is owed', () => {
    const { container } = render(bar(false));
    expect(container.querySelector('[data-caps]')!.className).toContain('whitespace-nowrap');
  });
  it('without a call owed the open-the-order link stays', () => {
    render(bar(false));
    expect(screen.getByText(/وسجّلي محاولة/)).toBeTruthy();
  });
});
