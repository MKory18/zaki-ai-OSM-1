// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import React from 'react';

/**
 * RE3a — «المحرر الجديد (تجريبي)»: the owner's switch for the new editor's frame. Pinned: it says what it changes (and what it does not) in the page's voice · it is drawn for anyone who sees
 * the page, enabled only with `confirmation.mode_switch` (and says whose it is) · a press sends ONLY `{ editor }` to the engine's switch door · a failed read draws nothing · a failed press
 * toasts and leaves the switch where it was.
 */
const { api, can, failed } = vi.hoisted(() => ({ api: vi.fn(), can: { value: true }, failed: vi.fn() }));
vi.mock('@/lib/api-client', () => ({ apiJson: (...a: unknown[]) => api(...a) }));
vi.mock('@/components/ui/Toast', () => ({ useToast: () => ({ failed }) }));
vi.mock('@/hooks/useCan', () => ({ useCan: (k: string) => (k === 'confirmation.mode_switch' ? can.value : false) }));
vi.mock('@/lib/db', () => ({ db: {} }));

import { RulesEditorSwitchCard } from './RulesEditorSwitchCard';

const DOOR = '/api/settings/confirmation-center/rules-engine/switch';
const answer = (editor: boolean) => ({ rulesEngineSwitch: { editor } });
beforeEach(() => {
  vi.clearAllMocks();
  can.value = true;
  api.mockResolvedValue(answer(false));
});
afterEach(cleanup);

describe('the card', () => {
  it('has its title and says what it changes: the shape of the page only — no rule, no number, no order — with the way back', async () => {
    render(<RulesEditorSwitchCard />);
    expect(await screen.findByText('المحرر الجديد (تجريبي)')).toBeTruthy();
    const text = document.body.textContent ?? '';
    expect(text).toContain('بيغيّر شكل هالصفحة بس');
    expect(text).toContain('ما بيغيّر قاعدة ولا رقم ولا طلب');
    expect(text).toContain('الصفحة القديمة');
    expect(text).toContain('مطفي = الصفحة زي ما هي');
    expect(api).toHaveBeenCalledWith(DOOR);
  });

  it('a press sends only `{ editor }` and shows the answer', async () => {
    api.mockResolvedValueOnce(answer(false)).mockResolvedValueOnce(answer(true));
    render(<RulesEditorSwitchCard />);
    const box = (await screen.findByRole('checkbox')) as HTMLInputElement;
    expect(box.checked).toBe(false);
    fireEvent.click(box);
    await waitFor(() => expect((screen.getByRole('checkbox') as HTMLInputElement).checked).toBe(true));
    const put = api.mock.calls[1];
    expect(put[0]).toBe(DOOR);
    expect(put[1]).toMatchObject({ method: 'PUT' });
    expect(JSON.parse(put[1].body)).toEqual({ editor: true });
  });

  it('NEGATIVE: without the permission it is shown, disabled, and says whose it is', async () => {
    can.value = false;
    render(<RulesEditorSwitchCard />);
    expect(((await screen.findByRole('checkbox')) as HTMLInputElement).disabled).toBe(true);
    expect(document.body.textContent).toContain('بيشغّله بس صاحب صلاحية');
  });

  it('NEGATIVE: a failed read draws nothing; a failed press toasts and the switch stays', async () => {
    api.mockRejectedValueOnce(new Error('x'));
    const { container } = render(<RulesEditorSwitchCard />);
    await waitFor(() => expect(api).toHaveBeenCalled());
    expect(container.textContent).toBe('');
    cleanup();
    api.mockReset();
    api.mockResolvedValueOnce(answer(false)).mockRejectedValueOnce(new Error('تعذر'));
    render(<RulesEditorSwitchCard />);
    fireEvent.click(await screen.findByRole('checkbox'));
    await waitFor(() => expect(failed).toHaveBeenCalledWith('تعذر'));
    expect((screen.getByRole('checkbox') as HTMLInputElement).checked).toBe(false);
  });
});
