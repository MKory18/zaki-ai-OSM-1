'use client';

import React from 'react';

/**
 * THE WIN-BACK CARD'S PLACE IN «شغلي» — the one seam between stage 3 and stage 6.
 *
 * The card is stage 6's (`@/components/confirmation/winback/WinbackOrderCard`, props `orderId`, `onDone`, `fallback`): it reads the allowed offers from its own
 * door, never takes a typed price, and draws `fallback` — the ordinary card, whole, with its ordinary gates — for every win-back the new rules are not acting
 * on. Mounting it is this component's one line. Until then the slot IS that fallback.
 */
export function WinbackSlot({ fallback }: { orderId: string; onDone: () => void | Promise<void>; fallback: React.ReactNode }) {
  return <div data-winback-slot>{fallback}</div>;
}
