'use client';

import React from 'react';
import { Segmented } from '@/components/ui/Segmented';
import { apiJson } from '@/lib/api-client';

/**
 * THE PIECES OF THE WIN-BACK TEMPLATE, shared by «قايمة الاسترجاع» and the win-back card on «طلباتي»: one set of doors and one set of controls (the owner, 2/12:
 * one screen). Nothing here prices: the number of pieces is sent and the price is the server's.
 */
const send = (url: string, method: 'POST' | 'PATCH', body: unknown) => apiJson(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

/** One piece or three, at the owner's two prices. */
export const winbackSetPieces = (orderId: string, pieces: number) => send(`/api/confirmation/winback/list/${orderId}`, 'PATCH', { pieces });

/** «واتساب» from the company's number, as the win-back template. */
export const winbackSendWhatsApp = (orderId: string) => send('/api/confirmation/whatsapp-template', 'POST', { orderId, purpose: 'winback' });
export const WINBACK_WHATSAPP_SENT_AR = 'انبعتت من رقم الشركة — ردّ الزبون بيوصل لصندوق الواتس';

/** The customer is closed for good: never offered a win-back again. */
export const winbackCloseCustomer = (orderId: string) => send(`/api/confirmation/winback/list/${orderId}/never`, 'POST', {});
export const WINBACK_CUSTOMER_CLOSED_AR = 'الزبون ما رح ينعرض بالاسترجاع مرة تانية';

/** …and the order is ended through the confirmation door, with her reason. */
export const winbackEndOrder = (order: { id: string; version?: number }, value: { rejectionReason: string; note: string }) =>
  send(`/api/orders/${order.id}/confirmation`, 'POST', { action: 'reject', expectedVersion: order.version, rejectionReason: value.rejectionReason, note: value.note, rejectionNote: value.note });

export const WINBACK_FOR_GOOD_LEAD_AR = 'بينلغى الطلب، والزبون ما بيرجع ينعرض بالاسترجاع مرة تانية أبداً. القرار بينسجّل باسمك.';

export function WinbackPieces({ orderNumber, pieces, options, disabled, onChange }: {
  orderNumber: string;
  pieces: number;
  /** The server's two prices. */
  options: { one: number; three: number };
  disabled?: boolean;
  onChange: (pieces: number) => void;
}) {
  return (
    <Segmented
      size="sm"
      aria-label={`عدد القطع — ${orderNumber}`}
      disabled={disabled}
      value={String(pieces)}
      onChange={(v) => {
        if (Number(v) !== pieces) onChange(Number(v));
      }}
      options={[
        { value: '3', label: `3 قطع — ${options.three}` },
        { value: '1', label: `قطعة — ${options.one}` },
      ]}
    />
  );
}
