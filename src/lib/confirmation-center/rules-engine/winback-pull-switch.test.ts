import { describe, expect, it } from 'vitest';
import { EMPTY_ENGINE_DOCUMENT, validateEngineDocument } from './model';
import { engineAt, setWinbackPull } from './storage';
import { offeredBeforeWhere, winbackPoolWhere } from '../../winback-private-list';
import { kindOf, newSince } from '../../winback-pool-pull';

const NOW = new Date('2026-12-01T10:00:00Z');

describe('the win-back pull switch lives in the engine document, default OFF', () => {
  it('a document saved before it existed reads as all OFF, and keeps its shape', () => {
    const checked = validateEngineDocument(EMPTY_ENGINE_DOCUMENT);
    expect(checked).toEqual({ ok: true, value: EMPTY_ENGINE_DOCUMENT });
    expect(engineAt(null, NOW.getTime()).inForce.winback?.pull === true).toBe(false);
  });

  it('is validated, in Arabic', () => {
    const ok = validateEngineDocument({ ...EMPTY_ENGINE_DOCUMENT, winback: { pull: true } });
    expect(ok).toEqual({ ok: true, value: { ...EMPTY_ENGINE_DOCUMENT, winback: { pull: true } } });
    for (const bad of [{ pull: 'yes' }, { pull: true, extra: true }, { pull: true, rulesOn: 'yes' }, 'on', null]) {
      const refused = validateEngineDocument({ ...EMPTY_ENGINE_DOCUMENT, winback: bad });
      expect(refused.ok).toBe(false);
      if (!refused.ok) expect(refused.errorAr).toMatch(/[؀-ۿ]/);
    }
  });

  it('setWinbackPull moves only this key, in every version, and adds none; OFF on nothing stored writes nothing', () => {
    expect(setWinbackPull(null, false, NOW.getTime(), 'o')).toBeNull();
    const created = setWinbackPull(null, true, NOW.getTime(), 'o');
    expect(created?.current).toEqual({ ...EMPTY_ENGINE_DOCUMENT, winback: { pull: true } });
    expect(created?.current.enabled).toBe(false); // the engine's own switch is untouched
    const off = setWinbackPull(created, false, NOW.getTime(), 'o');
    expect(off?.current.winback).toEqual({ pull: false });
    expect(off?.previous).toHaveLength(0);
  });
});

describe('the pool predicate and the new / old line', () => {
  const scope = { companyId: 'c', storeId: 's' };

  it('is the pool the list exits describe, plus «it replaces a cancelled order»; never a private list row', () => {
    expect(winbackPoolWhere(scope)).toEqual({ ...offeredBeforeWhere(scope), replacesOrderId: { not: null } });
    expect(winbackPoolWhere(scope)).toMatchObject({ winbackListUserId: null, claimedById: null, confirmationStatus: 'NEW', issues: { none: { status: 'OPEN' } }, customer: { is: { winbackNeverAt: null } } });
  });

  it('draws one line for SQL and memory: after-days + grace + one day', () => {
    const line = newSince(NOW, { afterDays: 14 });
    expect(NOW.getTime() - line.getTime()).toBe(17 * 86_400_000);
    expect(kindOf(line, NOW, { afterDays: 14 })).toBe('NEW');
    expect(kindOf(new Date(line.getTime() - 1), NOW, { afterDays: 14 })).toBe('OLD');
    expect(kindOf(null, NOW, { afterDays: 14 })).toBe('OLD');
  });
});
