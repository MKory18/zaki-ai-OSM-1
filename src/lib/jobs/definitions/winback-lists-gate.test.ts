import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CENTER_SETTINGS_TODAY } from '../../confirmation-center/settings-model';

/**
 * RE2c — THE `winback-lists` JOB UNDER THE REAL GATE: the real `winbackPolicy` and the real `winbackFlowOn` read the store's saved rules; only the two switches'
 * reads, the database and the stages below the job are stand-ins. OFF = the old behaviour (lists expire / move, nothing raised); ON = the auto-drop runs; OFF
 * pressed mid-way = the next tick raises nothing and touches nothing already created.
 */
const m = vi.hoisted(() => ({
  settings: '' as string,
  flow: { value: true },
  rules: { value: true },
  expireLists: vi.fn(async () => 0),
  autoMoveIdleLists: vi.fn(async () => 0),
  bulkAgents: vi.fn(async () => [{ id: 'a1', name: 'x', listOpen: 0 }]),
  winbackTakers: vi.fn(async () => [{ id: 'a1', name: 'x', listOpen: 0 }]),
  autoDropForStore: vi.fn(async () => 2),
  orderCount: vi.fn(async () => 0),
}));
vi.mock('../../db', () => ({ db: { company: { findUnique: async () => ({ settings: m.settings }) }, order: { count: m.orderCount } } }));
vi.mock('../../confirmation-center/agent-flow', () => ({ agentFlowOn: async () => m.flow.value }));
vi.mock('../../confirmation-center/rules-engine/engine-switch', () => ({ winbackRulesOn: async () => m.rules.value }));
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
  m.settings = JSON.stringify({ confirmationCenter: { v: 1, stores: { s1: { v: 1, current: { ...CENTER_SETTINGS_TODAY, winback }, effectiveAt: SAVED, savedAt: SAVED, byUserId: 'u', previous: [] } } } });
};

beforeEach(() => {
  vi.clearAllMocks();
  m.flow.value = true;
  m.rules.value = true;
  plant(rules);
});

describe('the job under the gate', () => {
  it('both ON and rules saved → the auto-drop runs with the store’s own rules and takers', async () => {
    const r = await winbackLists.run({ now: NOW } as never);
    expect(m.winbackTakers).toHaveBeenCalledTimes(1);
    expect(m.autoDropForStore).toHaveBeenCalledWith(expect.objectContaining({ id: 's1' }), rules, [{ id: 'a1', name: 'x', listOpen: 0 }], NOW);
    expect(r.detail).toContain('نزل للاسترجاع 2');
  });

  it('NEGATIVE: the win-back switch OFF (the default) → no taker read, no auto-drop; the lists run as they did', async () => {
    m.rules.value = false;
    const r = await winbackLists.run({ now: NOW } as never);
    expect(m.winbackTakers).not.toHaveBeenCalled();
    expect(m.autoDropForStore).not.toHaveBeenCalled();
    expect(m.expireLists).toHaveBeenCalledTimes(1);
    expect(r.detail).toBe('ما في شي');
  });

  it('NEGATIVE: the girls’ flow OFF → no auto-drop', async () => {
    m.flow.value = false;
    await winbackLists.run({ now: NOW } as never);
    expect(m.autoDropForStore).not.toHaveBeenCalled();
  });

  it('NEGATIVE: both ON but no rules saved → no auto-drop', async () => {
    plant(null);
    await winbackLists.run({ now: NOW } as never);
    expect(m.autoDropForStore).not.toHaveBeenCalled();
  });

  it('OFF pressed mid-way: the next tick raises nothing, and nothing already created is touched', async () => {
    await winbackLists.run({ now: NOW } as never);
    expect(m.autoDropForStore).toHaveBeenCalledTimes(1);
    m.rules.value = false;
    await winbackLists.run({ now: new Date(NOW.getTime() + 900_000) } as never);
    expect(m.autoDropForStore).toHaveBeenCalledTimes(1);
    // the lists of the old rules keep ticking on their own: expiry and idle moves are unchanged by the switch
    expect(m.expireLists).toHaveBeenCalledTimes(2);
  });

  it('a failing auto-drop never stops the lists’ own work', async () => {
    m.autoDropForStore.mockRejectedValueOnce(new Error('boom'));
    m.orderCount.mockResolvedValue(3);
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await winbackLists.run({ now: NOW } as never);
    quiet.mockRestore();
    expect(m.autoMoveIdleLists).toHaveBeenCalledTimes(1);
  });
});
