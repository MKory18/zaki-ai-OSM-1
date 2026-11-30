// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import React from 'react';

/** On a phone the card does not repeat the badge («شغّال هلّق» + since); the mechanism sentence and the three equal full-width buttons stay. */
const { phone } = vi.hoisted(() => ({ phone: { on: true } }));
vi.mock('@/hooks/useIsPhone', () => ({ useIsPhone: () => phone.on }));
vi.mock('@/lib/api-client', () => ({ apiJson: vi.fn(async () => ({ mode: STATE })) }));
vi.mock('@/components/ui/Confirm', () => ({ useConfirm: () => vi.fn() }));
const STATE = { storeId: 's1', mode: 'RULES', manualSubMode: 'SUPERVISOR_ASSIGNS', since: '2026-11-30T09:00:00Z', pendingRules: false, canSwitch: true, unreadable: false, aiRefusedAr: null };

import { ModeBar } from './ModeBar';

afterEach(cleanup);

describe('ModeBar on a phone', () => {
  it('drops the repeated title and since, keeps the sentence and three equal buttons', async () => {
    render(<ModeBar />);
    const group = await screen.findByRole('group', { name: 'اختار الوضع' });
    expect(screen.queryByText(/شغّال هلّق/)).toBeNull();
    expect(screen.queryByText(/^من /)).toBeNull();
    expect(screen.getByText(/البنت بتكبس/)).toBeTruthy();
    expect(group.className).toContain('grid-cols-3');
    expect(group.querySelectorAll('button')).toHaveLength(3);
  });
  it('on the desk the title and since are still there', async () => {
    phone.on = false;
    render(<ModeBar />);
    expect(await screen.findByText(/شغّال هلّق: بالقواعد/)).toBeTruthy();
    phone.on = true;
  });
});

describe('ModeBar refusals on a phone: ONE line, the reasons behind a tap', () => {
  const REFUSED = { ...STATE, canSwitch: false, aiRefusedAr: 'تحويل المتجر للوضع الذكي بدو صلاحية كاملة' };
  it('a viewer without the key sees one «ليش؟» line, both sentences inside the fold; buttons stay disabled', async () => {
    const { apiJson } = await import('@/lib/api-client');
    (apiJson as unknown as ReturnType<typeof vi.fn>).mockResolvedValueOnce({ mode: REFUSED });
    const { container } = render(<ModeBar />);
    const group = await screen.findByRole('group', { name: 'اختار الوضع' });
    const fold = container.querySelector('details[data-testid="why-refused"]')!;
    expect(fold.querySelector('summary')!.textContent).toContain('ليش؟');
    expect(fold.textContent).toContain('بدو صلاحية كاملة');
    expect(fold.textContent).toContain('تبديل الوضع بدو صلاحية');
    expect(container.querySelectorAll('p[data-testid="ai-refused"]')).toHaveLength(1);
    expect(container.querySelectorAll('details')).toHaveLength(1);
    group.querySelectorAll('button').forEach((b) => expect((b as HTMLButtonElement).disabled).toBe(true));
  });
  it('on the desk the two sentences stay plain paragraphs, no fold', async () => {
    phone.on = false;
    const { apiJson } = await import('@/lib/api-client');
    (apiJson as unknown as ReturnType<typeof vi.fn>).mockResolvedValueOnce({ mode: REFUSED });
    const { container } = render(<ModeBar />);
    await screen.findByText(/بدو صلاحية كاملة/);
    expect(container.querySelector('details')).toBeNull();
    expect(screen.getByText(/من «الصلاحيات»/)).toBeTruthy();
    phone.on = true;
  });
});
