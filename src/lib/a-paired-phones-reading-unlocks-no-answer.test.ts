import { describe, expect, it } from 'vitest';
import { assertCallProven, CallProofRefusal } from './call-proof-guard';

/**
 * DEFINITION OF DONE — PX9, «ما ردّ» unlocks from the helper's reading (owner's decision, parity FAIL 9).
 *  1. Server side, in the contact-attempts door's guard: a press of hers with fewer than the proof seconds elapsed is accepted when a LIVE paired phone of HERS has a reading of THIS
 *     order received at/after the press (any ring time, answered or not). Otherwise today's refusal, unchanged.
 *  2. Elapsed proof seconds: accepted for everybody exactly as before. «رقم خاطئ» is untouched (not guarded here).
 *  3. Refused: no reading · another order · another agent's device · received before the press · revoked device · an unpaired phone (no device at all).
 *  Blockers: none of money, order creation, schema or the reading route's contract.
 */

const T0 = new Date('2026-11-30T10:00:00.000Z').getTime();
const at = (ms: number) => new Date(T0 + ms);
type Reading = { companyId: string; orderId: string; userId: string; receivedAt: Date; device: { revokedAt: Date | null; userId: string; companyId: string } };

/** A tiny client that answers the guard's two reads the way the database would. */
function client(opts: { presses: Date[]; readings?: Reading[] }) {
  return {
    orderContactAttempt: {
      findMany: async () => opts.presses.map((createdAt, i) => ({ createdAt, result: 'OPENED', employeeId: 'u1', attemptNumber: i + 1 })),
    },
    callHelperReading: {
      findFirst: async ({ where }: { where: { companyId: string; orderId: string; userId: string; receivedAt: { gte: Date }; device: { revokedAt: null; userId: string; companyId: string } } }) =>
        (opts.readings ?? []).find(
          (r) =>
            r.companyId === where.companyId && r.orderId === where.orderId && r.userId === where.userId && r.receivedAt >= where.receivedAt.gte &&
            r.device.revokedAt === where.device.revokedAt && r.device.userId === where.device.userId && r.device.companyId === where.device.companyId
        ) ?? null,
    },
  } as never;
}
const reading = (over: Partial<Reading> = {}): Reading => ({
  companyId: 'c1', orderId: 'o1', userId: 'u1', receivedAt: at(8_000), device: { revokedAt: null, userId: 'u1', companyId: 'c1' }, ...over,
});
const ask = (c: unknown, nowMs: number, result = 'NO_ANSWER') =>
  assertCallProven(c as never, { companyId: 'c1', orderId: 'o1', employeeId: 'u1', claimedAt: null, result, door: 'ATTEMPT', now: at(nowMs), proofSeconds: 30 });
const refusal = async (p: Promise<unknown>) => p.then(() => null, (e) => e as CallProofRefusal);

describe('a paired phone’s reading opens «ما ردّ» before the wait', () => {
  it('paired + a reading after the press (not answered, 3 s ring) → accepted at 10 s, for all three results', async () => {
    for (const result of ['NO_ANSWER', 'BUSY', 'UNREACHABLE']) {
      await expect(ask(client({ presses: [at(0)], readings: [reading()] }), 10_000, result)).resolves.toEqual({ durationSeconds: 10 });
    }
  });
  it('an answered reading counts too — the mismatch stays accepted', async () => {
    await expect(ask(client({ presses: [at(0)], readings: [reading()] }), 12_000)).resolves.toEqual({ durationSeconds: 12 });
  });
  it('paired but NO reading and the seconds not elapsed → today’s refusal', async () => {
    const r = await refusal(ask(client({ presses: [at(0)] }), 10_000));
    expect(r).toMatchObject({ code: 'CALL_TOO_SOON', wait: { waitSeconds: 20 } });
  });
  it('unpaired (no device, so nothing reading-like exists) → refused, the timer only', async () => {
    expect(await refusal(ask(client({ presses: [at(0)], readings: [] }), 29_999))).toMatchObject({ code: 'CALL_TOO_SOON' });
  });
  it('a reading of another order → refused', async () => {
    expect(await refusal(ask(client({ presses: [at(0)], readings: [reading({ orderId: 'o2' })] }), 10_000))).toMatchObject({ code: 'CALL_TOO_SOON' });
  });
  it('a reading from another agent’s device → refused', async () => {
    const other = reading({ userId: 'u2', device: { revokedAt: null, userId: 'u2', companyId: 'c1' } });
    expect(await refusal(ask(client({ presses: [at(0)], readings: [other] }), 10_000))).toMatchObject({ code: 'CALL_TOO_SOON' });
  });
  it('a reading received BEFORE the press → refused', async () => {
    expect(await refusal(ask(client({ presses: [at(5_000)], readings: [reading({ receivedAt: at(4_999) })] }), 10_000))).toMatchObject({ code: 'CALL_TOO_SOON' });
  });
  it('a revoked / replaced device → refused', async () => {
    const dead = reading({ device: { revokedAt: at(9_000), userId: 'u1', companyId: 'c1' } });
    expect(await refusal(ask(client({ presses: [at(0)], readings: [dead] }), 10_000))).toMatchObject({ code: 'CALL_TOO_SOON' });
  });
  it('no press at all → refused NOT_STARTED even with a reading (the press is still what proves she dialled)', async () => {
    expect(await refusal(ask(client({ presses: [], readings: [reading()] }), 10_000))).toMatchObject({ code: 'CALL_NOT_STARTED' });
  });
  it('a read that fails is «no reading» — the timer stays', async () => {
    const broken = { orderContactAttempt: { findMany: async () => [{ createdAt: at(0), result: 'OPENED', employeeId: 'u1', attemptNumber: 1 }] } };
    expect(await refusal(ask(broken, 10_000))).toMatchObject({ code: 'CALL_TOO_SOON' });
  });
  it('proof elapsed → accepted exactly as today, with or without a reading', async () => {
    await expect(ask(client({ presses: [at(0)] }), 30_000)).resolves.toEqual({ durationSeconds: 30 });
    await expect(ask(client({ presses: [at(0)], readings: [reading()] }), 45_500)).resolves.toEqual({ durationSeconds: 45 });
  });
  it('«رقم خاطئ» is not guarded at this door', async () => {
    await expect(ask(client({ presses: [at(0)] }), 1_000, 'WRONG_NUMBER')).resolves.toEqual({ durationSeconds: null });
  });
});
