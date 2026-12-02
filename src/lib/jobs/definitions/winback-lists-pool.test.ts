import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CENTER_SETTINGS_TODAY } from '../../confirmation-center/settings-model';

/**
 * RE2d — THE `winback-lists` JOB WITH THE SHARED POOL: the real `winbackPolicy`, `winbackFlowOn` and `sharedPoolOn`; the database and the stages below the job are
 * stand-ins. Pool ON: the old private lists keep EXPIRING (they drain into the pool by themselves) but nobody is moved from one person to another. OFF: both run as before.
 * The expiry only ever touches rows that hold a list (`winbackListUserId != null`) — that is pinned on the real function in the end-to-end proof.
 */
const m = vi.hoisted(() => ({
  settings: '' as string,
  expireLists: vi.fn(async () => 0),
  autoMoveIdleLists: vi.fn(async () => 0),
  winbackTakers: vi.fn(async () => [{ id: 'a1', name: 'x', listOpen: 0 }]),
  bulkAgents: vi.fn(async () => [{ id: 'a1', name: 'x', listOpen: 0 }]),
  autoDropForStore: vi.fn(async () => 0),
  orderCount: vi.fn(async () => 4),
}));
vi.mock('../../db', () => ({ db: { company: { findUnique: async () => ({ settings: m.settings }) }, order: { count: m.orderCount } } }));
vi.mock('../../confirmation-center/agent-flow', () => ({ agentFlowOn: async () => true }));
vi.mock('../../winback-private-list', () => ({ expireLists: m.expireLists, autoMoveIdleLists: m.autoMoveIdleLists }));
vi.mock('../../winback-bulk', () => ({ bulkAgents: m.bulkAgents }));
vi.mock('../../winback-takers', () => ({ winbackTakers: m.winbackTakers }));
vi.mock('../../winback-auto-drop', () => ({ autoDropForStore: m.autoDropForStore }));
vi.mock('./shared', () => ({
  activeStores: async () => [{ id: 's1', companyId: 'c1', country: { workHoursStart: '09:00', workHoursEnd: '17:00', weekendDays: [5, 6], timezone: 'Asia/Amman' } }],
}));

import { winbackLists } from './winback-lists';

const SAVED = '2026-11-29T00:00:00.000Z';
const NOW = new Date('2026-12-01T09:00:00Z');
const rules = { afterDays: 3, reasons: [{ code: 'PRICE_TOO_HIGH', pricing: 'DISCOUNT' }], discounts: [] };
const plant = (winback: unknown) => {
  const v = <T,>(current: T) => ({ v: 1, current, effectiveAt: SAVED, savedAt: SAVED, byUserId: 'u', previous: [] });
  m.settings = JSON.stringify({
    confirmationCenter: { v: 1, stores: { s1: v({ ...CENTER_SETTINGS_TODAY, winback: rules }) } },
    rulesEngine: { v: 1, stores: { s1: v({ version: 1, enabled: false, rules: [], plans: [], assignments: [], winback }) } },
  });
};

beforeEach(() => {
  vi.clearAllMocks();
  plant({ pull: true, rulesOn: true, sharedPool: true });
});

describe('the job with the shared pool', () => {
  it('ON: the lists still expire into the pool, the auto-drop runs, and NOBODY is moved person to person', async () => {
    await winbackLists.run({ now: NOW } as never);
    expect(m.expireLists).toHaveBeenCalledTimes(1);
    expect(m.autoDropForStore).toHaveBeenCalledTimes(1);
    expect(m.autoMoveIdleLists).not.toHaveBeenCalled();
  });

  it('OFF (the default, or the key absent): the idle move runs as before', async () => {
    plant({ pull: true, rulesOn: true, sharedPool: false });
    await winbackLists.run({ now: NOW } as never);
    expect(m.autoMoveIdleLists).toHaveBeenCalledTimes(1);
    plant({ pull: true, rulesOn: true });
    await winbackLists.run({ now: NOW } as never);
    expect(m.autoMoveIdleLists).toHaveBeenCalledTimes(2);
  });

  it('NEGATIVE: the key is on but the win-back rules are not → still private lists, the move runs', async () => {
    plant({ pull: true, rulesOn: false, sharedPool: true });
    await winbackLists.run({ now: NOW } as never);
    expect(m.autoMoveIdleLists).toHaveBeenCalledTimes(1);
  });

  it('OFF pressed mid-way: the very next tick moves idle lists again, and the expiry never stopped', async () => {
    await winbackLists.run({ now: NOW } as never);
    expect(m.autoMoveIdleLists).not.toHaveBeenCalled();
    plant({ pull: true, rulesOn: true, sharedPool: false });
    await winbackLists.run({ now: new Date(NOW.getTime() + 900_000) } as never);
    expect(m.autoMoveIdleLists).toHaveBeenCalledTimes(1);
    expect(m.expireLists).toHaveBeenCalledTimes(2);
  });
});
