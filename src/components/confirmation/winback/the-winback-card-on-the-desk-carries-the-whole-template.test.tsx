// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import React from 'react';

/**
 * ONE SCREEN (the owner, 2/12): a win-back card on «طلباتي» carries the whole win-back template — the lost order, the new offer, the opening line, the 1 / 3 switch,
 * «واتس الاسترجاع» and «ما ينعرض تاني» — through the doors «قايمة الاسترجاع» uses, and never a typed price. And every type of card has its name and its own colour.
 */
const { api, rejected } = vi.hoisted(() => ({ api: vi.fn(async () => ({})), rejected: { submit: null as null | ((v: { rejectionReason: string; note: string }) => void) } }));
vi.mock('@/lib/api-client', () => ({ apiJson: (...a: unknown[]) => api(...(a as [])) }));
vi.mock('@/components/ui/Toast', () => ({ useToast: () => ({ failed: vi.fn(), done: vi.fn(), warn: vi.fn() }) }));
vi.mock('@/components/screens/confirmation/ActionDialogs', () => ({
  RejectDialog: (p: { title: string; onSubmit: (v: { rejectionReason: string; note: string }) => void }) => {
    rejected.submit = p.onSubmit;
    return <div role="dialog">{p.title}</div>;
  },
}));

import { TypeBadge } from '@/components/screens/confirmation/TypeBadge';
import type { TypeKey, WinbackCardData } from '@/lib/type-badge';
import { WinbackContext } from './WinbackContext';

const INFO: WinbackCardData = {
  old: { number: 'OLD-7', pieces: 3, total: 30, currency: 'JOD', how: 'ملغي بعد الشحن / مرتجع', reasonAr: 'رفض الاستلام', lostAt: '2026-11-20T10:00:00.000Z' },
  offer: { pieces: 3, total: 20, currency: 'JOD' },
  options: { one: 10, three: 20 },
  offersCard: false,
  opener: 'مرحبا، طلبك السابق رجع لعنّا',
};
const order = (winback: WinbackCardData | undefined = INFO) => ({ id: 'w1', orderNumber: 'WB-1', version: 4, _count: { contactAttempts: 1 }, winback });
const sent = () => (api.mock.calls as unknown as [string, { method: string; body: string }][]).map(([url, init]) => [init.method, url, JSON.parse(init.body)]);

beforeEach(() => vi.clearAllMocks());
afterEach(cleanup);

describe('the win-back block of a card', () => {
  it('says the lost order, how it was lost and why, the new offer and the opening line', () => {
    const { container } = render(<WinbackContext order={order()} onChanged={() => {}} />);
    for (const said of ['OLD-7', '3 قطع', 'ملغي بعد الشحن / مرتجع', 'رفض الاستلام', 'العرض الجديد', INFO.opener]) expect(container.textContent).toContain(said);
    expect(container.querySelector('input[type="number"], input[type="text"], textarea')).toBeNull();
  });

  it('the pieces switch sends the number of pieces and nothing else, then the desk is read again', async () => {
    const changed = vi.fn();
    render(<WinbackContext order={order()} onChanged={changed} />);
    fireEvent.click(screen.getByText('قطعة — 10'));
    await waitFor(() => expect(changed).toHaveBeenCalled());
    expect(sent()).toEqual([['PATCH', '/api/confirmation/winback/list/w1', { pieces: 1 }]]);
  });

  it('«واتس الاسترجاع» is the company’s win-back template', async () => {
    render(<WinbackContext order={order()} onChanged={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: /واتس الاسترجاع/ }));
    await waitFor(() => expect(sent()).toEqual([['POST', '/api/confirmation/whatsapp-template', { orderId: 'w1', purpose: 'winback' }]]));
  });

  it('«ما ينعرض تاني» asks first, closes the customer, then ends the order at the version she saw', async () => {
    render(<WinbackContext order={order()} onChanged={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: 'ما ينعرض تاني' }));
    expect(screen.getByRole('dialog').textContent).toBe('ما ينعرض تاني');
    expect(sent()).toEqual([]);
    rejected.submit!({ rejectionReason: 'CUSTOMER_CHANGED_MIND', note: '' });
    await waitFor(() => expect(sent()).toHaveLength(2));
    expect(sent()[0]).toEqual(['POST', '/api/confirmation/winback/list/w1/never', {}]);
    expect(sent()[1]).toMatchObject(['POST', '/api/orders/w1/confirmation', { action: 'reject', expectedVersion: 4, rejectionReason: 'CUSTOMER_CHANGED_MIND' }]);
  });

  it('NEGATIVE: a colleague’s desk gets the facts and no press; an order that is no win-back gets nothing', () => {
    const read = render(<WinbackContext order={order()} readOnly onChanged={() => {}} />);
    expect(read.container.textContent).toContain('OLD-7');
    expect(read.container.querySelectorAll('button')).toHaveLength(0);
    cleanup();
    expect(render(<WinbackContext order={{ ...order(), winback: undefined }} onChanged={() => {}} />).container.innerHTML).toBe('');
  });
});

describe('the type of a card', () => {
  const ALL: [TypeKey, string][] = [['NEW', 'جديد'], ['POSTPONED', 'مؤجل'], ['NO_ANSWER', 'لا رد'], ['FOLLOW_UP', 'متابعة'], ['WINBACK', 'استرجاع']];

  it('its name in words, what follows it, and one colour of the system per type — five types, five colours', () => {
    const colours = ALL.map(([key, label]) => {
      const { container } = render(<TypeBadge badge={{ key, label, ...(key === 'NO_ANSWER' ? { detail: 'محاولة 2 من 5' } : {}) }} />);
      const el = container.querySelector(`[data-type-badge="${key}"]`)!;
      expect(el.textContent).toBe(key === 'NO_ANSWER' ? 'لا رد · محاولة 2 من 5' : label);
      const colour = el.className.split(' ').filter((c) => c.startsWith('bg-') || c.startsWith('text-[')).join(' ');
      expect(colour).toMatch(/var\(--sys-/);
      cleanup();
      return colour;
    });
    expect(new Set(colours).size).toBe(ALL.length);
  });

  it('an answer without a type draws nothing', () => {
    expect(render(<TypeBadge />).container.innerHTML).toBe('');
  });
});
