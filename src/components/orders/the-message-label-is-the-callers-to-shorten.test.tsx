// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import React from 'react';

/**
 * The third contact button reads «الرسائل النصية من الموبايل» everywhere (spec §2.9) except «شغلي», whose row is
 * «اتصال» + «واتساب» + «رسالة» (spec §2.11, the reference preview). The caller shortens it; nobody else does.
 */

vi.mock('@/lib/api-client', () => ({ apiJson: vi.fn(async () => ({ templates: [] })) }));
vi.mock('@/context/signed-in-user', () => ({ useSignedInUser: () => ({ id: 'u1' }) }));
vi.mock('@/lib/can', () => ({ userCan: () => false }));

import { ContactButtons } from './ContactButtons';

const CONTEXT = { orderNumber: 'SY-2026-0002', customerName: 'x', region: 'y' };
const LONG = 'الرسائل النصية من الموبايل';
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('the message label', () => {
  it('stays the long one when the caller says nothing', () => {
    render(<ContactButtons phone="0952554562" countryCode="963" orderId="o1" context={CONTEXT} />);
    expect(screen.getByText(LONG)).toBeTruthy();
    expect(screen.queryByText('رسالة')).toBeNull();
  });

  it('reads «رسالة» when the caller passes it — «اتصال» and «واتساب» keep their titles', () => {
    render(<ContactButtons leadCall messageLabel="رسالة" phone="0952554562" countryCode="963" orderId="o1" context={CONTEXT} />);
    expect(screen.getByText('رسالة')).toBeTruthy();
    expect(screen.queryByText(LONG)).toBeNull();
    expect(screen.getByTitle('اتصال')).toBeTruthy();
    expect(screen.getByTitle('واتساب')).toBeTruthy();
  });

  it('on a phone the button says «رسالة» and keeps its title; by default it still says SMS', () => {
    vi.stubGlobal('navigator', { ...navigator, maxTouchPoints: 5, userAgent: 'Android' });
    render(<ContactButtons messageLabel="رسالة" phone="0952554562" countryCode="963" context={CONTEXT} />);
    const btn = screen.getByTitle('رسالة نصية');
    expect(btn.textContent).toBe('رسالة');
    cleanup();
    render(<ContactButtons phone="0952554562" countryCode="963" context={CONTEXT} />);
    expect(screen.getByTitle('رسالة نصية').textContent).toBe('SMS');
  });
});

describe('who passes it', () => {
  const walk = (d: string): string[] =>
    readdirSync(d).flatMap((f) => {
      const p = join(d, f);
      return statSync(p).isDirectory() ? walk(p) : /\.tsx$/.test(f) && !/\.test\./.test(f) ? [p] : [];
    });

  it('only the «شغلي» active-order card shortens it; the order panel and the classic desk keep the long one', () => {
    const passing = walk('src').filter((p) => /messageLabel=/.test(readFileSync(p, 'utf8')) && !p.endsWith('orders/ContactButtons.tsx'));
    expect(passing).toEqual([join('src', 'components/screens/confirmation/shughli/ActiveOrderCard.tsx')]);
    expect(readFileSync(passing[0], 'utf8')).toContain('messageLabel="رسالة"');
  });
});
