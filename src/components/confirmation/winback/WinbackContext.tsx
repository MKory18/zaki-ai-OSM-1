'use client';

import React, { useState } from 'react';
import { RiWhatsappLine } from '@remixicon/react';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Money } from '@/components/ui/Money';
import { useToast } from '@/components/ui/Toast';
import { RejectDialog } from '@/components/screens/confirmation/ActionDialogs';
import { arDate } from '@/lib/format';
import type { WinbackCardData } from '@/lib/type-badge';
import {
  WINBACK_CUSTOMER_CLOSED_AR, WINBACK_FOR_GOOD_LEAD_AR, WINBACK_WHATSAPP_SENT_AR, WinbackPieces, winbackCloseCustomer, winbackEndOrder, winbackSendWhatsApp, winbackSetPieces,
} from './winback-parts';

/**
 * WHAT A WIN-BACK ORDER'S CARD ON «طلباتي» ADDS (the owner, 2/12: the agent never opens another screen): the lost order, the new offer, the line she may open with,
 * the 1 / 3 switch while the offer cards do not act, «واتس الاسترجاع» and «ما ينعرض تاني». Every word and figure is the server's (`winback-desk.ts`); every press goes
 * through the doors «قايمة الاسترجاع» uses. «تأكيد», the outcomes and the attempt counter are the card's own.
 */
export interface WinbackContextOrder {
  id: string;
  orderNumber: string;
  version?: number;
  _count: { contactAttempts: number };
  winback?: WinbackCardData;
}

export function WinbackContext({ order, readOnly, onChanged }: {
  order: WinbackContextOrder;
  /** A colleague's desk, or a closed card: the facts, no press. */
  readOnly?: boolean;
  /** The desk is read again after any change. */
  onChanged: () => void | Promise<unknown>;
}) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [ending, setEnding] = useState(false);
  const info = order.winback;
  if (!info) return null;
  const { old, offer, options, opener } = info;

  const run = async (work: () => Promise<unknown>, said?: string) => {
    setBusy(true);
    try {
      await work();
      if (said) toast.done(said);
      await onChanged();
      return true;
    } catch (e) {
      toast.failed(e instanceof Error ? e.message : 'ما زبط');
      return false;
    } finally {
      setBusy(false);
    }
  };

  const endForGood = async (value: { rejectionReason: string; note: string }) => {
    // The customer first: if the end is refused, the one she closed for good stays closed and she ends the order again.
    if (!(await run(() => winbackCloseCustomer(order.id), WINBACK_CUSTOMER_CLOSED_AR))) return;
    if (await run(() => winbackEndOrder(order, value), `انلغى ${order.orderNumber} نهائياً`)) setEnding(false);
  };

  return (
    <section data-winback-context aria-label="طلب استرجاع">
      <Card plain padding="sm" className="space-y-1 text-note text-[var(--sys-foreground)]">
      {old && (
        <>
          <p>
            الطلب القديم <bdi dir="ltr">{old.number}</bdi> · {old.pieces} قطع · <Money value={old.total} currency={old.currency} /> · <b>{old.how}</b>
          </p>
          <p>
            سبب الإلغاء: <b>{old.reasonAr}</b>
            {old.lostAt && (
              <>
                {' '}
                · ضاع <bdi>{arDate(old.lostAt)}</bdi>
              </>
            )}
          </p>
        </>
      )}
      <p className="text-sm font-semibold text-[var(--sys-heading)]">
        العرض الجديد: {offer.pieces} قطع — <Money value={offer.total} currency={offer.currency} />
      </p>
      <p className="text-[var(--sys-muted-foreground)]">احكيله: «{opener}»</p>
      {!readOnly && (
        <div className="flex flex-wrap items-center gap-2">
          {options && <WinbackPieces orderNumber={order.orderNumber} pieces={offer.pieces} options={options} disabled={busy} onChange={(n) => void run(() => winbackSetPieces(order.id, n))} />}
          <Button type="button" size="sm" variant="secondary" disabled={busy} onClick={() => void run(() => winbackSendWhatsApp(order.id), WINBACK_WHATSAPP_SENT_AR)}>
            <RiWhatsappLine className="h-4 w-4" />
            واتس الاسترجاع
          </Button>
          <Button type="button" size="sm" variant="danger" disabled={busy} onClick={() => setEnding(true)}>
            ما ينعرض تاني
          </Button>
        </div>
      )}
      {ending && (
        <RejectDialog
          open
          orderNumber={order.orderNumber}
          busy={busy}
          hasAttempt={order._count.contactAttempts > 0}
          title="ما ينعرض تاني"
          lead={WINBACK_FOR_GOOD_LEAD_AR}
          onClose={() => setEnding(false)}
          onSubmit={(v) => void endForGood(v)}
        />
      )}
      </Card>
    </section>
  );
}
