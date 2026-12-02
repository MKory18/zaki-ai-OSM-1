// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import React from 'react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ruleSummaryLines, type RuleFacts } from '@/lib/confirmation-rule-summary';
import { QUEUE_MODES_DEFAULTS } from '@/lib/queue-modes-settings';

/**
 * «الاسترجاع: شغّال / موقّف» IN THE RULES EDITOR (the owner, 2/12): the one stored switch through the one door, shut for whoever the server says may not move it;
 * «لا يرد» and the auto-pause beside it; and «القاعدة بالمختصر» says them.
 */
const { api } = vi.hoisted(() => ({ api: vi.fn() }));
vi.mock('@/lib/api-client', () => ({ apiJson: (...a: unknown[]) => api(...a) }));
vi.mock('@/components/ui/Toast', () => ({ useToast: () => ({ failed: vi.fn(), done: vi.fn(), warn: vi.fn() }) }));

import { WinbackBucketControls } from './WinbackBucketControls';

const DOOR = '/api/settings/confirmation-center/rules-engine/switch';
const bucket = (over: Record<string, unknown> = {}) => ({
  rulesEngineSwitch: { winbackPull: false, winbackNoAnswer: { afterHours: 24, maxAttempts: 2 }, winbackPause: { enabled: false, newWaiting: null }, canSwitch: true, unreadable: false, ...over },
});
let stored = bucket();
const puts = () => api.mock.calls.filter((c) => c[1]?.method === 'PUT').map((c) => [c[0], JSON.parse(c[1].body)]);

beforeEach(() => {
  vi.clearAllMocks();
  stored = bucket();
  api.mockImplementation(async () => stored);
});
afterEach(cleanup);

describe('the controls', () => {
  it('«الاسترجاع: موقّف» → a press sends { winbackPull: true } to the engine’s one switch door', async () => {
    const saved = vi.fn();
    render(<WinbackBucketControls onSaved={saved} />);
    const toggle = await screen.findByRole('checkbox', { name: /الاسترجاع: موقّف/ });
    stored = bucket({ winbackPull: true });
    fireEvent.click(toggle);
    await screen.findByRole('checkbox', { name: /الاسترجاع: شغّال/ });
    expect(puts()).toEqual([[DOOR, { winbackPull: true }]]);
    expect(saved).toHaveBeenCalled();
  });

  it('«لا يرد» and the auto-pause go through the same door, each as its own setting', async () => {
    render(<WinbackBucketControls />);
    fireEvent.change(await screen.findByLabelText('يرجع بعد (ساعة)'), { target: { value: '48' } });
    fireEvent.change(screen.getByLabelText('أقصى عدد محاولات'), { target: { value: '3' } });
    fireEvent.click(screen.getByRole('button', { name: 'احفظ «لا يرد»' }));
    await waitFor(() => expect(puts()).toHaveLength(1));
    fireEvent.change(screen.getByLabelText('العدد (1 لـ 500)'), { target: { value: '30' } });
    fireEvent.click(screen.getByRole('checkbox', { name: 'وقّف الاسترجاع لما الجديد المستني فوق العدد' }));
    await waitFor(() => expect(puts()).toHaveLength(2));
    expect(puts()).toEqual([
      [DOOR, { winbackNoAnswer: { afterHours: 48, maxAttempts: 3 } }],
      [DOOR, { winbackPause: { enabled: true, newWaiting: 30 } }],
    ]);
  });

  it('NEGATIVE: whoever may not move the switch sees the state and every control shut', async () => {
    stored = bucket({ canSwitch: false });
    const { container } = render(<WinbackBucketControls />);
    await screen.findByRole('checkbox', { name: /الاسترجاع: موقّف/ });
    for (const el of container.querySelectorAll('input, button')) expect((el as HTMLInputElement).disabled).toBe(true);
  });

  it('there is one switch: the «الاسترجاع» card of the rules centre mounts these controls once, and no other control sends `winbackPull`', () => {
    const centre = readFileSync(join(process.cwd(), 'src/components/confirmation/rules/RulesCenter.tsx'), 'utf8');
    expect(centre.match(/<WinbackBucketControls /g)).toHaveLength(1);
  });
});

describe('«القاعدة بالمختصر»', () => {
  const facts: RuleFacts = { proofOn: true, priorityOn: true, roundsOn: false, returnsOn: false, hand: 3, idleMinutes: 20, workStart: '09:00', workEnd: '17:00', modes: QUEUE_MODES_DEFAULTS };

  it('says the switch, the «لا يرد» cycle and the auto-pause; a store with nothing to say reads as before', () => {
    const before = ruleSummaryLines(facts);
    const after = ruleSummaryLines({ ...facts, winback: { pull: true, noAnswer: { afterHours: 24, maxAttempts: 2 }, pause: { enabled: true, newWaiting: 30 } } });
    expect(after.slice(0, before.length)).toEqual(before);
    const added = after.slice(before.length).join(' ');
    for (const said of ['الاسترجاع شغّال', '24 ساعة', 'المحاولة 2', 'استرجاع بلا ردّ', 'فوق 30']) expect(added).toContain(said);
    expect(before.join(' ')).not.toContain('استرجاع بلا ردّ');
    expect(ruleSummaryLines({ ...facts, winback: { pull: false, noAnswer: { afterHours: 2, maxAttempts: 1 }, pause: null } }).slice(before.length).join(' ')).toContain('الاسترجاع موقّف');
  });
});
