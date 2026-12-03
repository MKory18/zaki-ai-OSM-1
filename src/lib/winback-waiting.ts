import type { Prisma } from '@prisma/client';
import { readReturnsMode, readyToPullWhere, winbackReadyWhere, type QueueScope } from './confirmation-queue';
import { calendarOf } from './confirmation-own-rules';
import type { ReturnsMode } from './no-answer-returns';
import { db } from './db';
import { agentFlowOn } from './confirmation-center/agent-flow';
import { readDeskAgents, type DeskCountry } from './confirmation-center/desk-context';
import { winbackBucketSettings, winbackPullOn, type WinbackBucketSettings } from './confirmation-center/rules-engine/engine-switch';
import { centerAt, readStoreCenter } from './confirmation-center/store-settings';
import { winbackPoolWindow } from './winback-pool-pull';
import { winbackPoolWhere, winbackReturnedWhere } from './winback-private-list';

/**
 * ═══════════════════════════════════════════════════════════════════════
 * HOW MANY WIN-BACKS WAIT, AND WHETHER THE BUCKET IS PAUSED (the owner, 2/12). Server only.
 *
 * «الجديد المستني» NEVER COUNTS A WIN-BACK (`notAWinbackOrder` sits in the pull's own predicate); win-backs are counted here, apart.
 * THE AUTO-PAUSE: with the store's «وقّف الاسترجاع لما الجديد المستني فوق N» on, the win-back bucket deals nothing while MORE than N truly-new orders wait. Nothing is
 * written when it pauses or resumes: it is asked at every pull.
 * ═══════════════════════════════════════════════════════════════════════
 */

type Client = Prisma.TransactionClient | typeof db;

/** Truly new: takeable, never rung, no win-back — the very pile «الجديد المستني» of the queue's health is. */
export const trulyNewWhere = (scope: QueueScope, now: Date) => ({ ...readyToPullWhere(scope, undefined, now), confirmationStatus: 'NEW', contactAttempts: { none: {} } });

/** The win-backs of the shared bucket that are ready, by the queue's own «ready»: the pool and those that came back. A private list is not in it. */
export const sharedWinbackWaitingWhere = (scope: QueueScope, now: Date, returns?: ReturnsMode | null): Prisma.OrderWhereInput => ({
  AND: [{ OR: [winbackPoolWhere(scope), winbackReturnedWhere(scope)] }, winbackReadyWhere(scope, now, returns)],
});

const returnsOf = (companyId: string, country: DeskCountry, now: Date) => readReturnsMode(db, companyId, { now, calendar: () => calendarOf(country) });

/** Is the win-back bucket paused right now? Off, never set, or the whole feature switched off = no. `known`: the settings when the caller has already read them. */
export async function winbackPaused(companyId: string, storeId: string, now: Date, client: Client = db, known?: WinbackBucketSettings): Promise<boolean> {
  const { pause, deskOn } = known ?? (await winbackBucketSettings(companyId, storeId));
  if (!deskOn || !pause?.enabled) return false;
  return (await client.order.count({ where: trulyNewWhere({ companyId, storeId }, now) })) > pause.newWaiting;
}

/** The shared win-backs waiting in a store — the supervisor's number, beside «الجديد» and never inside it. */
export const countSharedWinbackWaiting = (scope: QueueScope, now: Date, client: Client = db, returns?: ReturnsMode | null): Promise<number> => client.order.count({ where: sharedWinbackWaitingWhere(scope, now, returns) });

/** The same number for a board that must not fall with it: unreadable = not said (never a zero that was not counted). */
export async function sharedWinbackWaiting(scope: QueueScope, country: DeskCountry, now: Date): Promise<number | undefined> {
  try {
    return await countSharedWinbackWaiting(scope, now, db, await returnsOf(scope.companyId, country, now));
  } catch (error) {
    console.warn('[confirmation/winback-waiting] unreadable — not shown:', error instanceof Error ? error.name : 'unknown');
    return undefined;
  }
}

/**
 * HOW MANY WIN-BACKS «اسحبي الطلب التالي» COULD HAND HER NOW — her part of the number above the button, so the button is never dead while one waits for her and never
 * promises one it will not give: the switch, the new flow, not the manual mode, her seat takes win-backs, not paused, and the bucket's own window (every refusal of it).
 * Zero on any doubt.
 */
export async function herWinbackWaiting(companyId: string, storeId: string, userId: string, country: DeskCountry, now: Date): Promise<number> {
  try {
    if (!storeId || !(await winbackPullOn(companyId, storeId)) || !(await agentFlowOn(companyId, storeId))) return 0;
    if (centerAt((await readStoreCenter(db, companyId, storeId)).doc, now.getTime()).rule.mode === 'MANUAL') return 0;
    const bucket = await winbackBucketSettings(companyId, storeId);
    if (await winbackPaused(companyId, storeId, now, db, bucket)) return 0;
    if (!(await readDeskAgents(companyId, storeId, country)).some((a) => a.id === userId && a.takesWinback)) return 0;
    const returns = await returnsOf(companyId, country, now);
    return (await winbackPoolWindow(db, { scope: { companyId, storeId }, now, forUserId: userId, returns }, { afterDays: 0, noList: !bucket.deskOn }, 'ANY')).length;
  } catch (error) {
    console.warn('[confirmation/winback-waiting] unreadable — not counted:', error instanceof Error ? error.name : 'unknown');
    return 0;
  }
}
