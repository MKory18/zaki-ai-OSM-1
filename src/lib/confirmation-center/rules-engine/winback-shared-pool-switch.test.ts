import { beforeEach, describe, expect, it, vi } from 'vitest';

/** RE2d — `winback.sharedPool`: the document field, its setter, and the reader (`sharedPoolOn`) that fails closed and needs the win-back rules acting. */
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

import { CENTER_SETTINGS_TODAY } from '../settings-model';
import { EMPTY_ENGINE_DOCUMENT, validateEngineDocument } from './model';
import { engineAt, setWinbackPull, setWinbackRules, setWinbackSharedPool } from './storage';
import { sharedPoolOn } from '../../winback-shared-pool';

const NOW = new Date('2026-12-01T10:00:00Z');
const SAVED = '2026-11-30T00:00:00.000Z';
const versioned = <T,>(current: T) => ({ v: 1, current, effectiveAt: SAVED, savedAt: SAVED, byUserId: null, previous: [] });
const plant = (winback?: unknown, flow: 'NEW' | 'OLD' = 'NEW') => {
  store.settings = JSON.stringify({
    confirmationCenter: { v: 1, stores: { s1: versioned({ ...CENTER_SETTINGS_TODAY, agentFlow: flow }) } },
    rulesEngine: { v: 1, stores: { s1: versioned({ ...EMPTY_ENGINE_DOCUMENT, ...(winback === undefined ? {} : { winback }) }) } },
  });
};

beforeEach(() => {
  store.settings = null;
  store.throws = false;
});

describe('the document field', () => {
  it('is optional and boolean (Arabic refusal otherwise); an old document reads as OFF', () => {
    const on = { ...EMPTY_ENGINE_DOCUMENT, winback: { pull: false, rulesOn: true, sharedPool: true } };
    expect(validateEngineDocument(on)).toEqual({ ok: true, value: on });
    expect(validateEngineDocument({ ...EMPTY_ENGINE_DOCUMENT, winback: { pull: true, rulesOn: true } })).toEqual({ ok: true, value: { ...EMPTY_ENGINE_DOCUMENT, winback: { pull: true, rulesOn: true } } });
    const refused = validateEngineDocument({ ...EMPTY_ENGINE_DOCUMENT, winback: { pull: false, sharedPool: 'yes' } });
    expect(refused.ok).toBe(false);
    if (!refused.ok) expect(refused.errorAr).toMatch(/[؀-ۿ]/);
  });

  it('setWinbackSharedPool moves only its key, in every version; OFF on nothing stored writes nothing; the other keys are kept', () => {
    expect(setWinbackSharedPool(null, false, NOW.getTime(), 'o')).toBeNull();
    const base = setWinbackPull(setWinbackRules(null, true, NOW.getTime(), 'o'), true, NOW.getTime(), 'o');
    const on = setWinbackSharedPool(base, true, NOW.getTime(), 'o');
    expect(on?.current.winback).toEqual({ pull: true, rulesOn: true, sharedPool: true });
    expect(on?.previous).toHaveLength(0);
    expect(setWinbackSharedPool(on, false, NOW.getTime(), 'o')?.current.winback).toEqual({ pull: true, rulesOn: true, sharedPool: false });
    expect(setWinbackPull(on, false, NOW.getTime(), 'o')?.current.winback).toEqual({ pull: false, rulesOn: true, sharedPool: true });
    expect(engineAt(on, NOW.getTime()).inForce.winback?.sharedPool).toBe(true);
  });

  it('turning the win-back RULES off takes the pool off with them (no dormant switch); an old document is unchanged', () => {
    const on = setWinbackSharedPool(setWinbackRules(null, true, NOW.getTime(), 'o'), true, NOW.getTime(), 'o');
    expect(setWinbackRules(on, false, NOW.getTime(), 'o')?.current.winback).toEqual({ pull: false, rulesOn: false, sharedPool: false });
    const old = setWinbackRules(setWinbackPull(null, true, NOW.getTime(), 'o'), true, NOW.getTime(), 'o');
    expect(setWinbackRules(old, false, NOW.getTime(), 'o')?.current.winback).toEqual({ pull: true, rulesOn: false });
  });
});

describe('sharedPoolOn — both the rules acting and the key, fails closed, not cached', () => {
  it('true only with the girls’ flow ON, rulesOn and sharedPool', async () => {
    plant({ pull: false, rulesOn: true, sharedPool: true });
    expect(await sharedPoolOn('c1', 's1')).toBe(true);
  });

  it('NEGATIVE: the key alone is not enough (rules off, or the girls’ flow off), and the default is off', async () => {
    plant({ pull: false, rulesOn: false, sharedPool: true });
    expect(await sharedPoolOn('c1', 's1')).toBe(false);
    plant({ pull: false, rulesOn: true, sharedPool: true }, 'OLD');
    expect(await sharedPoolOn('c1', 's1')).toBe(false);
    plant({ pull: false, rulesOn: true });
    expect(await sharedPoolOn('c1', 's1')).toBe(false);
    plant({ pull: true });
    expect(await sharedPoolOn('c1', 's1')).toBe(false);
    plant();
    expect(await sharedPoolOn('c1', 's1')).toBe(false);
  });

  it('NEGATIVE: nothing stored, another store, no store, unreadable settings, a failing read → false, never a throw', async () => {
    store.settings = null;
    expect(await sharedPoolOn('c1', 's1')).toBe(false);
    plant({ pull: false, rulesOn: true, sharedPool: true });
    expect(await sharedPoolOn('c1', 's2')).toBe(false);
    expect(await sharedPoolOn('c1', '')).toBe(false);
    store.settings = '{not json';
    expect(await sharedPoolOn('c1', 's1')).toBe(false);
    store.throws = true;
    const quiet = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    expect(await sharedPoolOn('c1', 's1')).toBe(false);
    quiet.mockRestore();
  });

  it('the next read sees the OFF press at once', async () => {
    plant({ pull: false, rulesOn: true, sharedPool: true });
    expect(await sharedPoolOn('c1', 's1')).toBe(true);
    plant({ pull: false, rulesOn: true, sharedPool: false });
    expect(await sharedPoolOn('c1', 's1')).toBe(false);
  });
});
