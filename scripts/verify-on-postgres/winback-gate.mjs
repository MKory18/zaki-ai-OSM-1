/**
 * THE WIN-BACK GATE HARNESS (RE2c) — the REAL `winback-lists` job, the REAL gate (`winbackPolicy` → `winbackFlowOn` → `agentFlowOn` + `winbackRulesOn`), the REAL
 * auto-drop and the REAL creator (`offerOne`, unchanged), the REAL card pick and confirm guard — on the real Prisma client against the scratch PostgreSQL. The unit
 * tests double the database; the nested filters, the `replacesOrderId @unique` and the money of a real order only mean something on real tables.
 *
 * DEFINITION OF DONE:
 *   1. Runs only against the scratch database (`scratchUrl` + `assertScratchUrl`, DATABASE_URL set before `db.ts` is imported).
 *   2. It writes ONLY inside its own isolated companies (a fresh stamp each run). Nothing else is touched.
 *   3. OFF (the default): with the girls' flow ON but `winback.rulesOn` OFF, a job tick raises NOTHING — the old rules.
 *   4. ON: one tick raises win-back orders for the recently cancelled orders through the unchanged `offerOne`: one per customer, never a customer closed for good ·
 *      who said no twice · with a live order · whose reason is a «never» reason or not in the store's rules · lost before the window; each priced only from the
 *      store's offer discounts (the server's price), handed to a private list of a taker, dealt evenly. A second tick finds nothing (`replacesOrderId`).
 *      At most AUTO_DROP_PER_RUN a tick per store.
 *   5. The pick door takes only `{ offerId, expectedVersion }`; the confirm guard accepts only the server's price (a tampered total, no pick → refused), and is never
 *      asked while the gate is off.
 *   6. OFF pressed mid-way: the next tick raises nothing, and the orders already created are byte for byte as they were.
 *   7. Exit code 0 when it ran to the end (and, with `--assert`, every case matched), 2 when a database/Prisma error stopped it, 3 when `--assert` found a mismatch.
 *
 *   node scripts/verify-on-postgres/winback-gate.mjs [--assert]
 */
import * as prismaPackage from '@prisma/client';
import { argv, assertScratchUrl, relaunchUnderTsx, scratchUrl } from './lib.mjs';

relaunchUnderTsx(import.meta.url);

const PrismaClient = prismaPackage.PrismaClient ?? prismaPackage.default.PrismaClient;
const args = argv({ assert: 'flag' });
const url = scratchUrl();
assertScratchUrl(url);
process.env.DATABASE_URL = url;
for (const k of ['DIRECT_URL', 'SHADOW_DATABASE_URL']) delete process.env[k];
if (process.env.NODE_ENV === 'production') delete process.env.NODE_ENV;

const { winbackLists } = await import('../../src/lib/jobs/definitions/winback-lists.ts');
const { winbackPolicy } = await import('../../src/lib/winback-policy.ts');
const { winbackRulesFor, assertWinbackConfirmPrice, WinbackPriceRefusal } = await import('../../src/lib/winback-confirm-guard.ts');
const { selectWinbackOffer } = await import('../../src/lib/winback-card.ts');
const { AUTO_DROP_PER_RUN } = await import('../../src/lib/winback-auto-drop.ts');
const { CENTER_SETTINGS_TODAY } = await import('../../src/lib/confirmation-center/settings-model.ts');
const { documentWithAgentFlow, CONFIRMATION_CENTER_SETTINGS_KEY } = await import('../../src/lib/confirmation-center/store-settings.ts');
const { setWinbackRules, RULES_ENGINE_SETTINGS_KEY } = await import('../../src/lib/confirmation-center/rules-engine/storage.ts');
const { resolveAudience } = await import('../../src/lib/notification-audience.ts');
const probe = new PrismaClient({ datasourceUrl: url, log: [{ emit: 'stdout', level: 'error' }] });

const mismatches = [];
function check(what, ok, detail = '') {
  if (ok) console.log(`${args.assert ? 'ASSERT OK    ' : 'ok           '}${what}`);
  else {
    console.log(`${args.assert ? 'ASSERT FAIL  ' : 'DIFFERENT    '}${what}${detail ? ` — ${detail}` : ''}`);
    mismatches.push(what);
  }
}

const HOUR = 3_600_000;
const now = new Date();
const ago = (h) => new Date(now.getTime() - h * HOUR);
const stamp = String(Date.now()).slice(-7);
const quiet = (fn) => async (...a) => {
  const log = console.warn;
  console.warn = () => undefined;
  try {
    return await fn(...a);
  } finally {
    console.warn = log;
  }
};

try {
  const company = await probe.company.create({ data: { name: `KIT-WBGATE-${stamp}` } });
  const country = await probe.country.create({
    data: { companyId: company.id, code: 'JO', name: 'الأردن', currencyCode: 'JOD', minorUnit: 2, orderPrefix: 'KWB', timezone: 'Asia/Amman', workHoursStart: '00:00', workHoursEnd: '23:59', weekendDays: [] },
  });
  const region = await probe.region.create({ data: { countryId: country.id, name: 'عمّان' } });
  let seq = 0;

  /** One isolated store: two takers with a win-back seat each, one product with two offers, the store's saved win-back rules. */
  async function makeStore(label) {
    const store = await probe.store.create({ data: { companyId: company.id, countryId: country.id, name: `KIT-WBG-${label}-${stamp}`, slug: `kit-wbg-${label}-${stamp}` } });
    const takers = [];
    for (const n of [1, 2]) {
      const user = await probe.user.create({ data: { companyId: company.id, email: `wbg-${label}-${n}-${stamp}@scratch.test`, name: `كيت ${label} ${n}`, passwordHash: 'x', role: 'CONFIRMATION_AGENT', status: 'ACTIVE' } });
      await probe.userCountryAccess.create({ data: { userId: user.id, countryId: country.id } });
      await probe.confirmationRule.create({
        data: { companyId: company.id, storeId: store.id, name: `seat ${n}`, kind: 'AGENT_TURN', isActive: true, effectiveFrom: ago(48), createdById: user.id, payload: { turn: n, userId: user.id, takesWinback: true, noAnswerHour: null, winbackHour: null } },
      });
      takers.push(user);
    }
    const product = await probe.product.create({ data: { companyId: company.id, storeId: store.id, name: 'منتج الاسترجاع', sku: `KWBG-${label}-${stamp}`, basePrice: 20, status: 'ACTIVE' } });
    const one = await probe.offer.create({ data: { companyId: company.id, productId: product.id, name: 'قطعة', quantity: 1, sellingPrice: 20 } });
    const three = await probe.offer.create({ data: { companyId: company.id, productId: product.id, name: '٣ قطع', quantity: 3, sellingPrice: 45 } });
    return { store, takers, product, offers: { one, three } };
  }

  /** Writes the store's two switches exactly as the doors do: the girls' flow in the centre's document, `winback.rulesOn` in the engine's. */
  async function setGate(s, { flow, rulesOn, rules = true }) {
    const row = await probe.company.findUnique({ where: { id: company.id }, select: { settings: true } });
    const all = row?.settings ? JSON.parse(row.settings) : {};
    const winback = rules
      ? { afterDays: 3, reasons: [{ code: 'PRICE_TOO_HIGH', pricing: 'DISCOUNT' }], discounts: [{ offerId: s.offers.one.id, kind: 'PERCENT', value: 10 }, { offerId: s.offers.three.id, kind: 'PERCENT', value: 10 }] }
      : null;
    const center = documentWithAgentFlow(null, flow ? 'NEW' : 'OLD', now.getTime(), 'kit');
    center.current = { ...CENTER_SETTINGS_TODAY, ...(winback ? { winback } : {}), ...(flow ? { agentFlow: 'NEW' } : {}) };
    center.previous = [];
    const engine = setWinbackRules(null, true, now.getTime(), 'kit');
    if (!rulesOn) engine.current.winback = { pull: false, rulesOn: false };
    const stores = (key, doc) => ({ v: 1, stores: { ...(all[key]?.stores ?? {}), [s.store.id]: doc } });
    all[CONFIRMATION_CENTER_SETTINGS_KEY] = stores(CONFIRMATION_CENTER_SETTINGS_KEY, center);
    all[RULES_ENGINE_SETTINGS_KEY] = stores(RULES_ENGINE_SETTINGS_KEY, engine);
    await probe.company.update({ where: { id: company.id }, data: { settings: JSON.stringify(all) } });
  }

  async function cancelled(s, key, { reason = 'PRICE_TOO_HIGH', lostH = 96, customer = null, never = false } = {}) {
    seq += 1;
    const cust =
      customer ??
      (await probe.customer.create({
        data: { companyId: company.id, storeId: s.store.id, fullName: `زبون كيت ${seq}`, phone: `97${stamp}${seq}`, rawPhone: `097${stamp}${seq}`, address: 'عنوان', city: region.name, country: 'JO', totalOrders: 1, ...(never ? { winbackNeverAt: ago(200) } : {}) },
      }));
    const number = `KWB-${stamp}-${key}`;
    const order = await probe.order.create({
      data: {
        companyId: company.id, countryId: country.id, storeId: s.store.id, orderNumber: number, merchantRef: number, regionId: region.id, customerId: cust.id, productId: s.product.id, quantity: 1, sellingPrice: 20,
        shippingCost: 0, totalAmount: 20, currency: 'JOD', estimatedCostOfGoods: 7, source: 'Manual', status: 'REJECTED', confirmationStatus: 'REJECTED', shippingStatus: 'NOT_READY', rejectionReason: reason,
      },
    });
    await probe.orderStatusLog.create({ data: { companyId: company.id, orderId: order.id, statusType: 'CONFIRMATION', newValue: 'REJECTED', changedById: s.takers[0].id, changedByRole: 'CONFIRMATION_AGENT', createdAt: ago(lostH) } });
    return { order, customer: cust };
  }
  const replacementsOf = (s) => probe.order.findMany({ where: { companyId: company.id, storeId: s.store.id, replacesOrderId: { not: null } }, orderBy: { orderNumber: 'asc' } });
  const tick = quiet(async () => winbackLists.run({ now }));

  // ───── store A: the refusals and the prices ─────
  const A = await makeStore('A');
  const ok1 = await cancelled(A, 'OK1');
  const ok2 = await cancelled(A, 'OK2');
  const ok3 = await cancelled(A, 'OK3');
  const closedForGood = await cancelled(A, 'NEVER', { never: true });
  const twiceCustomer = (await cancelled(A, 'TWICE-OLD', { lostH: 24 * 40 })).customer;
  await cancelled(A, 'TWICE-NEW', { customer: twiceCustomer });
  const liveCust = (await cancelled(A, 'LIVE')).customer;
  await probe.order.create({
    data: {
      companyId: company.id, countryId: country.id, storeId: A.store.id, orderNumber: `KWB-${stamp}-LIVE-NEW`, merchantRef: `KWB-${stamp}-LIVE-NEW`, regionId: region.id, customerId: liveCust.id, productId: A.product.id,
      quantity: 1, sellingPrice: 20, shippingCost: 0, totalAmount: 20, currency: 'JOD', estimatedCostOfGoods: 7, source: 'Manual', status: 'NEW', confirmationStatus: 'NEW', shippingStatus: 'NOT_READY',
    },
  });
  await cancelled(A, 'WRONGNUM', { reason: 'WRONG_NUMBER' });
  await cancelled(A, 'NOTINRULES', { reason: 'CUSTOMER_CHANGED_MIND' });
  await cancelled(A, 'TOOOLD', { lostH: 24 * 20 });
  await cancelled(A, 'TOOFRESH', { lostH: 10 });
  const eligible = [ok1, ok2, ok3].map((x) => x.order.orderNumber);

  // 3. OFF — the default: the girls' flow ON, the win-back switch OFF.
  await setGate(A, { flow: true, rulesOn: false });
  check('OFF: winbackPolicy is null (the old rules) while the win-back switch is off', (await quiet(winbackPolicy)(probe, company.id, A.store.id, now)) === null);
  await tick();
  check('OFF (rulesOn off, flow on): a job tick raises nothing', (await replacementsOf(A)).length === 0);
  await setGate(A, { flow: false, rulesOn: true });
  await tick();
  check('OFF (flow off, rulesOn on): a job tick raises nothing', (await replacementsOf(A)).length === 0);
  await setGate(A, { flow: true, rulesOn: true, rules: false });
  await tick();
  check('OFF (both on, no win-back rules saved): a job tick raises nothing', (await replacementsOf(A)).length === 0);

  // 4. ON.
  await setGate(A, { flow: true, rulesOn: true });
  check('ON: winbackPolicy returns the store’s saved rules', (await quiet(winbackPolicy)(probe, company.id, A.store.id, now))?.afterDays === 3);
  await tick();
  const made = await replacementsOf(A);
  const madeFor = new Set((await probe.order.findMany({ where: { id: { in: made.map((o) => o.replacesOrderId) } }, select: { orderNumber: true } })).map((o) => o.orderNumber));
  check('ON: raised exactly for the three eligible cancelled orders', made.length === 3 && eligible.every((n) => madeFor.has(n)), `made=${made.length} for=${[...madeFor].join(',')}`);
  check('ON: none for the customer closed for good, who said no twice, with a live order, a «never» reason, a reason outside the rules, lost before / inside the cooling window', [...madeFor].every((n) => eligible.includes(n)));
  check('ON: one order per customer', new Set(made.map((o) => o.customerId)).size === made.length);
  const takerIds = new Set(A.takers.map((t) => t.id));
  check('ON: each is on a private list of a taker (held by her, never the shared pool — that is RE2d)', made.every((o) => o.winbackListUserId && takerIds.has(o.winbackListUserId) && o.claimedById === o.winbackListUserId));
  const perTaker = A.takers.map((t) => made.filter((o) => o.winbackListUserId === t.id).length).sort();
  check('ON: dealt evenly (2 and 1)', JSON.stringify(perTaker) === JSON.stringify([1, 2]), perTaker.join(','));
  const prices = made.map((o) => Number(o.totalAmount));
  check('ON: priced ONLY from the store’s offer discounts — the server’s 18.00 (قطعة −10٪) or 40.50 (٣ قطع −10٪), never the old 20', prices.every((p) => p === 18 || p === 40.5), prices.join(','));
  check('ON: every one carries its win-back terms', made.every((o) => o.winbackTerms && typeof o.winbackTerms === 'object'));
  const audit = await probe.auditLog.findMany({ where: { companyId: company.id, action: 'WINBACK_AUTO_DROPPED' } });
  check('ON: one audit line with counts only', audit.length === 1 && JSON.parse(audit[0].newData ?? '{}').made === 3);

  // idempotent
  const before = JSON.stringify(made.map((o) => [o.id, o.totalAmount, o.winbackListUserId, o.winbackTerms]));
  await tick();
  const again = await replacementsOf(A);
  check('ON: a second tick finds nothing (replacesOrderId @unique) and changes nothing', again.length === 3 && JSON.stringify(again.map((o) => [o.id, o.totalAmount, o.winbackListUserId, o.winbackTerms])) === before);

  // 5. card pick and confirm guard
  const target = made[0];
  const pickers = await resolveAudience({ companyId: company.id, storeId: A.store.id, audience: { userIds: [target.winbackListUserId] } });
  const ctx = { user: pickers[0], companyId: company.id, storeId: A.store.id, country: { code: 'JO', minorUnit: 2, currencyCode: 'JOD' } };
  const guard = quiet(async (mutate) => {
    const policy = await winbackPolicy(probe, company.id, A.store.id, now);
    if (!policy) return 'NO_POLICY';
    try {
      await assertWinbackConfirmPrice(probe, { companyId: company.id, orderId: target.id, policy, minorUnit: 2, currencyCode: 'JOD', now });
      return 'OK';
    } catch (e) {
      return e instanceof WinbackPriceRefusal ? e.code : `ERR ${e}`;
    }
  });
  check('GUARD: no pick yet → refused WINBACK_OFFER_REQUIRED', (await guard()) === 'WINBACK_OFFER_REQUIRED');
  const fresh = await probe.order.findUnique({ where: { id: target.id }, select: { version: true, winbackTerms: true } });
  const picked = await quiet(selectWinbackOffer)(ctx, target.id, { offerId: A.offers.one.id, expectedVersion: fresh.version, price: 1 }, now);
  check('PICK: a body that carries a price is refused whole (400), nothing written', picked.ok === false && picked.status === 400);
  const pick = await quiet(selectWinbackOffer)(ctx, target.id, { offerId: A.offers.one.id, expectedVersion: fresh.version }, now);
  check('PICK: the server prices it: 18.00', pick.ok === true && pick.total === 18, JSON.stringify(pick));
  check('GUARD: the picked offer at the server’s price → accepted', (await guard()) === 'OK');
  await probe.order.update({ where: { id: target.id }, data: { totalAmount: 5 } });
  check('GUARD: a total typed on the order sheet → refused WINBACK_PRICE_MISMATCH', (await guard()) === 'WINBACK_PRICE_MISMATCH');
  await probe.order.update({ where: { id: target.id }, data: { totalAmount: 18 } });
  check('GUARD: restored → accepted again', (await guard()) === 'OK');
  const ordinary = await probe.order.findFirst({ where: { id: ok1.order.id }, select: { winbackTerms: true, storeId: true } });
  check('GUARD: an ordinary order is never asked', (await quiet(winbackRulesFor)(probe, company.id, ordinary, now)) === null);

  // 6. OFF pressed mid-way
  const frozen = JSON.stringify((await replacementsOf(A)).map((o) => [o.id, o.totalAmount, o.winbackListUserId, o.winbackTerms, o.version]));
  await cancelled(A, 'LATE');
  await setGate(A, { flow: true, rulesOn: false });
  check('OFF mid-way: the guard is no longer asked (the old rules)', (await guard()) === 'NO_POLICY');
  await tick();
  const afterOff = await replacementsOf(A);
  check('OFF mid-way: the next tick raises nothing for the new cancellation', afterOff.length === 3);
  check('OFF mid-way: orders already created are untouched, byte for byte', JSON.stringify(afterOff.map((o) => [o.id, o.totalAmount, o.winbackListUserId, o.winbackTerms, o.version])) === frozen);

  // 4b. the per-run cap
  const B = await makeStore('B');
  for (let i = 0; i < AUTO_DROP_PER_RUN + 5; i += 1) await cancelled(B, `CAP${String(i).padStart(3, '0')}`);
  await setGate(B, { flow: true, rulesOn: true });
  await tick();
  check(`ON: at most AUTO_DROP_PER_RUN (${AUTO_DROP_PER_RUN}) a tick per store`, (await replacementsOf(B)).length === AUTO_DROP_PER_RUN);
  await tick();
  const capped = await replacementsOf(B);
  check('ON: the next tick raises only the remainder — no duplicates', capped.length === AUTO_DROP_PER_RUN + 5 && new Set(capped.map((o) => o.replacesOrderId)).size === capped.length);
} catch (e) {
  console.error(`\nوقف الفحص بخطأ قاعدة/Prisma: ${e instanceof Error ? e.stack : e}`);
  await probe.$disconnect();
  process.exit(2);
}

await probe.$disconnect();
if (args.assert && mismatches.length) {
  console.error(`\nفرق (${mismatches.length}): ${mismatches.join(' | ')}`);
  process.exit(3);
}
process.exit(0);
