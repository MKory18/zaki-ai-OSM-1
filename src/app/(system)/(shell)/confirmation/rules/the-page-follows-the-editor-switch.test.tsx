import { beforeEach, describe, expect, it, vi } from 'vitest';
import React from 'react';

/**
 * RE3a — THE PAGE AT `/confirmation/rules` FOLLOWS THE STORE'S EDITOR SWITCH. Pinned: switch OFF → today's screen, with today's props · switch ON → the new editor's lazy door with the same lines ·
 * `?classic=1` → the old screen even when ON (the way back) · `?classic=<anything else>` does not · the switch is read for the OPEN store · the guard comes first and a refusal reaches nobody ·
 * the switch's reader failing closed is the old page.
 */
const { guard, on, shell, summary } = vi.hoisted(() => ({
  guard: vi.fn(async (_route: string) => ({})),
  on: vi.fn(async (_c: string, _s: string) => false),
  shell: vi.fn(async () => ({ companyId: 'c1', store: { id: 's7', country: { id: 'k1' } } })),
  summary: vi.fn(() => ['سطر']),
}));
vi.mock('@/lib/page-guard', () => ({ guardRoute: guard, requireShellContext: shell }));
vi.mock('@/lib/db', () => ({ db: { country: { findUnique: async () => ({ workHoursStart: '09:00', workHoursEnd: '17:00' }) } } }));
vi.mock('@/lib/confirmation-rule-summary', () => ({ readRuleFacts: async () => ({}), ruleSummaryLines: summary }));
vi.mock('@/lib/confirmation-center/rules-engine/engine-switch', () => ({ rulesEditorOn: on }));
vi.mock('@/components/screens/ConfirmationRulesScreen', () => ({ ConfirmationRulesScreen: () => null }));
vi.mock('@/components/confirmation/rules-editor/shell/RulesEditorLoader', () => ({ RulesEditorLoader: () => null }));

import Page from './page';
import { ConfirmationRulesScreen } from '@/components/screens/ConfirmationRulesScreen';
import { RulesEditorLoader } from '@/components/confirmation/rules-editor/shell/RulesEditorLoader';

const render = async (sp: { classic?: string } = {}) => (await Page({ searchParams: Promise.resolve(sp) })) as React.ReactElement<{ lines: string[] }>;

beforeEach(() => {
  vi.clearAllMocks();
  on.mockResolvedValue(false);
});

describe('the page', () => {
  it('switch OFF: the old screen with the server’s lines — and nothing of the editor', async () => {
    const el = await render();
    expect(el.type).toBe(ConfirmationRulesScreen);
    expect(el.props).toEqual({ lines: ['سطر'] });
  });

  it('switch ON: the new editor, with the same lines, read for the open store', async () => {
    on.mockResolvedValue(true);
    const el = await render();
    expect(el.type).toBe(RulesEditorLoader);
    expect(el.props).toEqual({ lines: ['سطر'] });
    expect(on).toHaveBeenCalledWith('c1', 's7');
  });

  it('`?classic=1` opens the old screen even with the switch ON, and does not even ask the switch', async () => {
    on.mockResolvedValue(true);
    expect((await render({ classic: '1' })).type).toBe(ConfirmationRulesScreen);
    expect(on).not.toHaveBeenCalled();
  });

  it('NEGATIVE: any other `classic` value is not the way back', async () => {
    on.mockResolvedValue(true);
    for (const classic of ['0', 'true', '', 'yes']) expect((await render({ classic })).type).toBe(RulesEditorLoader);
  });

  it('NEGATIVE: the guard comes first — a refusal reaches neither the switch nor the screens', async () => {
    guard.mockRejectedValueOnce(new Error('Forbidden'));
    await expect(render()).rejects.toThrow('Forbidden');
    expect(on).not.toHaveBeenCalled();
    expect(guard).toHaveBeenCalledWith('/confirmation/rules');
  });
});
