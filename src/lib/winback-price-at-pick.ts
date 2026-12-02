import type { Prisma } from '@prisma/client';
import { lockCustomerForPull } from './twins-follow-the-pull';
import { returnedAfterShipping } from './winback';
import {
  allowedWinbackOffers, hasWinbackTerms, neverDrops, offerOrderWrite, orderMatchesOffer, originalUnits, pickInitialOffer, pricingOf, readWinbackProductOffers, winbackPieceCost,
  type WinbackTerms,
} from './winback-offers';
import type { CenterWinback } from './confirmation-center/settings-model';

/**
 * ═══════════════════════════════════════════════════════════════════════
 * A WIN-BACK RAISED BEFORE THE STORE'S RULES, PRICED BY THEM ONCE, BEFORE IT IS DEALT (the owner, 2/12). Server only; asked only while the store's win-back rules act.
 *
 * The same offers, discounts, reason table and arithmetic as the order the creator raises under the rules (`winback-offers.ts`), from the CANCELLED order's reason, offer and
 * pieces. It writes the same row — no second order, no second price — inside the pull's own transaction, so what she is handed is the one price there is.
 *
 *  · AN ORDER THAT ALREADY CARRIES TERMS is not touched: it was priced by the rules.
 *  · AN ORDER SOMEBODY WORKED is not re-priced: a call logged on it, a status beyond NEW, or her 1 / 3 switch. It is dealt as it stands.
 *  · FAIL CLOSED: a reason that never drops, more than one product, another currency, no allowed offer, or the row moving under us — it is NOT dealt; it waits.
 * ═══════════════════════════════════════════════════════════════════════
 */

export interface PriceAtPickAsk {
  companyId: string;
  storeId: string;
  userId: string;
  policy: CenterWinback;
  minorUnit: number;
  currencyCode: string;
  now: Date;
}

const SELECT = {
  id: true, version: true, customerId: true, confirmationStatus: true, claimedById: true, currency: true, winbackTerms: true, productId: true, productNameSnapshot: true, deliveryFee: true, shippingCost: true,
  discountAmount: true, totalAmount: true, priceIncludesDelivery: true, quantity: true,
  items: { select: { productId: true, productName: true, quantity: true, freeQuantity: true, lineTotal: true } },
  contactAttempts: { take: 1, select: { id: true } },
  replaces: {
    select: {
      rejectionReason: true, deliveryFailureReason: true, shippingStatus: true, shippedAt: true, offerId: true, estimatedCostOfGoods: true, quantity: true, freeQuantity: true,
      items: { select: { quantity: true, freeQuantity: true } },
    },
  },
} satisfies Prisma.OrderSelect;

/** May this win-back be dealt now? True: it was priced already, somebody worked it, or it has just been priced. False: it cannot be priced, and is not dealt. */
export async function priceWinbackBeforeDeal(tx: Prisma.TransactionClient, ask: PriceAtPickAsk, orderId: string): Promise<boolean> {
  const order = await tx.order.findFirst({ where: { id: orderId, companyId: ask.companyId, storeId: ask.storeId }, select: SELECT });
  if (!order) return false;
  if (hasWinbackTerms(order) || order.confirmationStatus !== 'NEW' || order.contactAttempts.length > 0) return true;
  const switched = await tx.auditLog.findFirst({ where: { companyId: ask.companyId, entity: 'Order', entityId: orderId, action: 'WINBACK_PIECES_SWITCHED' }, select: { id: true } });
  if (switched) return true;

  const source = order.replaces;
  if (!source || neverDrops(source) || order.currency !== ask.currencyCode) return false;
  const products = [...new Set(order.items.map((l) => l.productId))];
  const productId = products[0] ?? order.productId;
  if (products.length > 1 || !productId) return false;

  const unitCost = await winbackPieceCost(tx, ask.companyId, productId, source);
  const catalogue = await readWinbackProductOffers(tx, { companyId: ask.companyId, storeId: ask.storeId, productIds: [productId], minorUnit: ask.minorUnit, now: ask.now });
  const allowed = allowedWinbackOffers({ offers: catalogue.offers.get(productId) ?? [], discounts: ask.policy.discounts, pricing: pricingOf(ask.policy, source.rejectionReason), minorUnit: ask.minorUnit, unitCost });
  const offer = pickInitialOffer(allowed, { offerId: source.offerId, units: originalUnits(source) });
  if (!offer) return false;
  const written = offerOrderWrite(order, offer, unitCost, ask.minorUnit);
  if (!written) return false;
  const rewrite = !orderMatchesOffer(order, productId, offer, ask.minorUnit);
  const terms: WinbackTerms = { v: 1, reason: source.rejectionReason ?? null, returned: returnedAfterShipping(source), productId, selected: null };

  // The customer's lock BEFORE the row is written, in the order the pull itself takes them.
  if (order.customerId) await lockCustomerForPull(tx, order.customerId);
  const won = await tx.order.updateMany({
    where: { id: orderId, companyId: ask.companyId, version: order.version, confirmationStatus: 'NEW', claimedById: order.claimedById },
    data: { winbackTerms: terms as unknown as Prisma.InputJsonValue, ...(rewrite ? written.data : {}), version: { increment: 1 } },
  });
  if (won.count !== 1) return false;
  if (rewrite) {
    const productName = order.items.find((l) => l.productId === productId)?.productName ?? order.productNameSnapshot ?? '';
    await tx.orderItem.deleteMany({ where: { orderId } });
    await tx.orderItem.create({ data: { companyId: ask.companyId, orderId, productId, productName, ...written.line, addedById: ask.userId, addedStage: 'INTAKE' } });
  }
  await tx.orderActivity.create({
    data: {
      companyId: ask.companyId, orderId, userId: ask.userId, action: 'WINBACK_PRICED_AT_PULL',
      metadata: JSON.stringify({ offerId: offer.offerId, price: offer.price, pieces: offer.units, was: { total: Number(order.totalAmount ?? 0), quantity: order.quantity }, rewrote: rewrite }),
    },
  });
  return true;
}
