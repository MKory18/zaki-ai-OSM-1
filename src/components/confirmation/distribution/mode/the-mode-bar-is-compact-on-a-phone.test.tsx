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
