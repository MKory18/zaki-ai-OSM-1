import { beforeEach, describe, expect, it, vi } from 'vitest';

/** RE2c — `winback.rulesOn`: the document field and the reader that fails closed. */
const store = vi.hoisted(() => ({ settings: null as string | null, throws: false }));
vi.mock('../../db', () => ({
  db: {
    company: {
      findUnique: async () => {
        if (store.throws) throw new Error('boom');
        return { settings: store.settings };
      },
    },
  },
}));

import { EMPTY_ENGINE_DOCUMENT, validateEngineDocument } from './model';
import { engineAt, setWinbackPull, setWinbackRules } from './storage';
import { winbackRulesOn } from './engine-switch';

const NOW = new Date('2026-12-01T10:00:00Z');
const plant = (winback?: unknown) => {
  const v = { v: 1, current: { ...EMPTY_ENGINE_DOCUMENT, ...(winback === undefined ? {} : { winback }) }, effectiveAt: '2026-11-30T00:00:00.000Z', savedAt: '2026-11-30T00:00:00.000Z', byUserId: null, previous: [] };
  store.settings = JSON.stringify({ rulesEngine: { v: 1, stores: { s1: v } } });
};

beforeEach(() => {
  store.settings = null;
  store.throws = false;
});

describe('the document field', () => {
  it('is optional and boolean, and the document keeps its shape', () => {
    expect(validateEngineDocument({ ...EMPTY_ENGINE_DOCUMENT, winback: { pull: false, rulesOn: true } })).toEqual({ ok: true, value: { ...EMPTY_ENGINE_DOCUMENT, winback: { pull: false, rulesOn: true } } });
    expect(validateEngineDocument({ ...EMPTY_ENGINE_DOCUMENT, winback: { pull: true } })).toEqual({ ok: true, value: { ...EMPTY_ENGINE_DOCUMENT, winback: { pull: true } } });
    const refused = validateEngineDocument({ ...EMPTY_ENGINE_DOCUMENT, winback: { pull: false, rulesOn: 'yes' } });
    expect(refused.ok).toBe(false);
    if (!refused.ok) expect(refused.errorAr).toMatch(/[؀-ۿ]/);
  });

  it('setWinbackRules moves only this key, in every version; OFF on nothing stored writes nothing; pull is kept', () => {
    expect(setWinbackRules(null, false, NOW.getTime(), 'o')).toBeNull();
    const created = setWinbackRules(null, true, NOW.getTime(), 'o');
    expect(created?.current).toEqual({ ...EMPTY_ENGINE_DOCUMENT, winback: { pull: false, rulesOn: true } });
    expect(created?.current.enabled).toBe(false);
    const pulling = setWinbackPull(created, true, NOW.getTime(), 'o');
    expect(pulling?.current.winback).toEqual({ pull: true, rulesOn: true });
    const off = setWinbackRules(pulling, false, NOW.getTime(), 'o');
    expect(off?.current.winback).toEqual({ pull: true, rulesOn: false });
    expect(off?.previous).toHaveLength(0);
    expect(engineAt(off, NOW.getTime()).inForce.winback?.rulesOn).toBe(false);
  });
});

describe('winbackRulesOn — fails closed, not cached', () => {
  it('true only for rulesOn: true in the document in force', async () => {
    plant({ pull: false, rulesOn: true });
    expect(await winbackRulesOn('c1', 's1')).toBe(true);
    plant({ pull: false, rulesOn: false });
    expect(await winbackRulesOn('c1', 's1')).toBe(false);
  });

  it('NEGATIVE: an old document (no field), nothing stored, another store, no store → false', async () => {
    plant({ pull: true });
    expect(await winbackRulesOn('c1', 's1')).toBe(false);
    plant();
    expect(await winbackRulesOn('c1', 's1')).toBe(false);
    store.settings = null;
    expect(await winbackRulesOn('c1', 's1')).toBe(false);
    plant({ pull: false, rulesOn: true });
    expect(await winbackRulesOn('c1', 's2')).toBe(false);
    expect(await winbackRulesOn('c1', '')).toBe(false);
  });

  it('NEGATIVE: unreadable settings or a failing read → false, never a throw', async () => {
    store.settings = '{not json';
    expect(await winbackRulesOn('c1', 's1')).toBe(false);
    store.throws = true;
    expect(await winbackRulesOn('c1', 's1')).toBe(false);
  });

  it('the next read sees the OFF press at once', async () => {
    plant({ pull: false, rulesOn: true });
    expect(await winbackRulesOn('c1', 's1')).toBe(true);
    plant({ pull: false, rulesOn: false });
    expect(await winbackRulesOn('c1', 's1')).toBe(false);
  });
});
