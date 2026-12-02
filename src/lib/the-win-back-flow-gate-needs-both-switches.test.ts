import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * RE2c — THE WIN-BACK GATE, a deliberate ruling on the OLD test `the-win-back-flow-gate-is-off-until-wired.test.ts`, which held the answer to OFF
 * «until the girls' flow switch is wired». It is wired now, so that test's intent is superseded, not worked around: this one replaces it.
 * The gate is true ONLY with both: the girls' flow (`agentFlowOn`) AND the owner's win-back switch (`winback.rulesOn`). Never true on an error.
 */
const sw = vi.hoisted(() => ({ agentFlowOn: vi.fn(async () => true), winbackRulesOn: vi.fn(async () => true) }));
vi.mock('./confirmation-center/agent-flow', () => ({ agentFlowOn: sw.agentFlowOn }));
vi.mock('./confirmation-center/rules-engine/engine-switch', () => ({ winbackRulesOn: sw.winbackRulesOn }));

import { winbackFlowOn } from './winback-flow-gate';

beforeEach(() => {
  vi.clearAllMocks();
  sw.agentFlowOn.mockResolvedValue(true);
  sw.winbackRulesOn.mockResolvedValue(true);
});

describe('the win-back flow gate', () => {
  it('true only with both switches on', async () => {
    expect(await winbackFlowOn('c1', 's1')).toBe(true);
    expect(sw.agentFlowOn).toHaveBeenCalledWith('c1', 's1');
    expect(sw.winbackRulesOn).toHaveBeenCalledWith('c1', 's1');
  });

  it('NEGATIVE: false when the girls’ flow is OFF — and the win-back switch is not even asked', async () => {
    sw.agentFlowOn.mockResolvedValue(false);
    expect(await winbackFlowOn('c1', 's1')).toBe(false);
    expect(sw.winbackRulesOn).not.toHaveBeenCalled();
  });

  it('NEGATIVE: false when the win-back switch is OFF, even with the girls’ flow on', async () => {
    sw.winbackRulesOn.mockResolvedValue(false);
    expect(await winbackFlowOn('c1', 's1')).toBe(false);
  });

  it('NEGATIVE: never true on an error of either switch', async () => {
    sw.agentFlowOn.mockRejectedValueOnce(new Error('db down'));
    expect(await winbackFlowOn('c1', 's1')).toBe(false);
    sw.winbackRulesOn.mockRejectedValueOnce(new Error('db down'));
    expect(await winbackFlowOn('c1', 's1')).toBe(false);
  });

  it('NEGATIVE: no store → false, nothing asked', async () => {
    expect(await winbackFlowOn('c1', '')).toBe(false);
    expect(await winbackFlowOn('', 's1')).toBe(false);
    expect(sw.agentFlowOn).not.toHaveBeenCalled();
  });

  it('is not cached: the next question after an OFF press is OFF', async () => {
    expect(await winbackFlowOn('c1', 's1')).toBe(true);
    sw.winbackRulesOn.mockResolvedValue(false);
    expect(await winbackFlowOn('c1', 's1')).toBe(false);
  });
});
