// @vitest-environment jsdom
import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { AgentsColumn } from './AgentsColumn';

const settings = { forced: { noAnswer: null, winback: null } } as never;
const seats = [{ turn: 1, userId: 'u1', takesWinback: true, noAnswerHour: null, winbackHour: null }];
const card = (hand: string) => ({
  id: 'u1', name: 'A', workFrom: 540, workTo: 1020, checkedIn: true, roles: [], shiftsToday: [],
  numbers: { hand: { value: 7, from: hand }, idleMinutes: { value: 30, from: 'من القاعدة الأساسية' }, pullPerHour: { value: 5, from: 'من القاعدة الأساسية' } },
});

function open(desk: never[], canEdit: boolean, onSpecialRules = vi.fn()) {
  render(<AgentsColumn desk={desk} seats={seats} settings={settings} canEdit={canEdit} onSeats={vi.fn()} onSpecialRules={onSpecialRules} />);
  fireEvent.click(screen.getByRole('button', { name: /A/ }));
  return onSpecialRules;
}
const rule = (id: string) => document.querySelector(`[data-agent-rule="${id}"]`) as HTMLElement;

import { afterEach } from 'vitest';
afterEach(cleanup);

describe('the agent card lists every effective rule, tagged general or hers', () => {
  it('shows on duty, work hours, turn and hand limit; the general hand limit is «عامة»', () => {
    open([card('من القاعدة الأساسية')] as never, true);
    for (const id of ['on-duty', 'work-hours', 'turn', 'hand-limit']) expect(rule(id)).toBeTruthy();
    expect(rule('hand-limit').getAttribute('data-own')).toBe('no');
    expect(rule('hand-limit').textContent).toContain('عامة');
  });
  it('a hand limit from her own rule is «خاصة إلها»; the button goes to the special rules', () => {
    const go = open([card('من قاعدة «x»')] as never, true);
    expect(rule('hand-limit').getAttribute('data-own')).toBe('yes');
    fireEvent.click(rule('hand-limit').querySelector('button')!);
    expect(go).toHaveBeenCalled();
  });
  it('read-only without edit: no customise button on the hand limit', () => {
    open([card('من القاعدة الأساسية')] as never, false);
    expect(rule('hand-limit').querySelector('button')).toBeNull();
  });
});
