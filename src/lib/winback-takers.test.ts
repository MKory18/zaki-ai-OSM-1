import { beforeEach, describe, expect, it, vi } from 'vitest';

/** RE2c — `winbackTakers` WAS NEVER TESTED: the desk's «بتاخد استرجاع» seats ∩ who may be handed an order. Names are stand-ins; only ids matter. */
const m = vi.hoisted(() => ({ readDeskAgents: vi.fn(), bulkAgents: vi.fn() }));
vi.mock('./confirmation-center/desk-context', () => ({ readDeskAgents: m.readDeskAgents }));
vi.mock('./winback-bulk', () => ({ bulkAgents: m.bulkAgents }));

import { dealEvenly, winbackTakers } from './winback-takers';

const scope = { companyId: 'c1', storeId: 's1' };
const country = { timezone: 'Asia/Amman', workHoursStart: '09:00', workHoursEnd: '17:00', weekendDays: [5, 6] };
beforeEach(() => vi.clearAllMocks());

describe('winbackTakers', () => {
  it('keeps, in the bulk order, only those who both take win-back at the desk and may be handed an order', async () => {
    m.readDeskAgents.mockResolvedValue([{ id: 'a1', takesWinback: true }, { id: 'a2', takesWinback: false }, { id: 'a3', takesWinback: true }]);
    m.bulkAgents.mockResolvedValue([{ id: 'a3', name: 'x', listOpen: 2 }, { id: 'a2', name: 'y', listOpen: 0 }, { id: 'a9', name: 'z', listOpen: 0 }]);
    expect(await winbackTakers(scope, country)).toEqual([{ id: 'a3', name: 'x', listOpen: 2 }]);
    expect(m.readDeskAgents).toHaveBeenCalledWith('c1', 's1', country);
    expect(m.bulkAgents).toHaveBeenCalledWith(scope);
  });

  it('NEGATIVE: nobody takes win-back → nobody (so the auto-drop raises nothing)', async () => {
    m.readDeskAgents.mockResolvedValue([{ id: 'a1', takesWinback: false }]);
    m.bulkAgents.mockResolvedValue([{ id: 'a1', name: 'x', listOpen: 0 }]);
    expect(await winbackTakers(scope, country)).toEqual([]);
  });

  it('NEGATIVE: someone who takes win-back but may not be handed an order is not a taker', async () => {
    m.readDeskAgents.mockResolvedValue([{ id: 'a1', takesWinback: true }]);
    m.bulkAgents.mockResolvedValue([]);
    expect(await winbackTakers(scope, country)).toEqual([]);
  });
});

describe('dealEvenly', () => {
  it('each order to whoever holds the fewest open rows at that moment; a tie goes to the first listed', () => {
    const out = dealEvenly(['o1', 'o2', 'o3', 'o4'], [{ id: 'a', listOpen: 2 }, { id: 'b', listOpen: 0 }]);
    expect(out.map((d) => d.agentId)).toEqual(['b', 'b', 'a', 'b']);
  });
  it('NEGATIVE: no takers → nothing dealt', () => {
    expect(dealEvenly(['o1'], [])).toEqual([]);
  });
});
