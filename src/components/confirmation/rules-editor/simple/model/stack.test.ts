import { describe, expect, it } from 'vitest';
import type { OrderingStack } from '@/lib/confirmation-center/rules-engine/model';
import { validateRule } from '@/lib/confirmation-center/rules-engine/model';
import { SORT_PIECE_KEYS, SORT_PIECES } from '@/lib/confirmation-center/rules-engine/registry';
import { EMPTY_STACK, addPiece, moveByKeyboard, pieceOffers, removePiece, reorderSources, reorderStack, setPieceOn, setPieceParams, sourceParamsOf, sourcePills, toggleSource, type SourceParams } from './stack';
import { rngOf } from './world.fixture';

const live = [
  { value: 'meta', labelAr: 'ميتا' },
  { value: 'tiktok', labelAr: 'تيك توك' },
  { value: 'site', labelAr: 'الموقع' },
  { value: 'wa', labelAr: 'واتساب' },
];
const stackOf = (...keys: (typeof SORT_PIECE_KEYS)[number][]): OrderingStack => keys.reduce(addPiece, EMPTY_STACK);
const order = (s: OrderingStack) => s.pieces.map((p) => p.piece);

describe('the ordering stack', () => {
  it('offers only the WIRED pieces the chosen buckets support', () => {
    const offers = pieceOffers(['NEW'], EMPTY_STACK).map((o) => o.piece);
    const wired = SORT_PIECES.filter((p) => p.status === 'WIRED').map((p) => p.key);
    expect(offers.every((k) => wired.includes(k))).toBe(true);
    expect(pieceOffers(['DEFERRED_DUE'], EMPTY_STACK).map((o) => o.piece)).not.toContain('TIME_WINDOW');
    expect(pieceOffers(['NEW'], stackOf('OLDEST')).find((o) => o.piece === 'OLDEST')?.present).toBe(true);
  });

  it('a new piece is on (VALUE_RANGE_FIRST is added off), and every default is a valid piece', () => {
    expect(addPiece(EMPTY_STACK, 'OLDEST').pieces[0].on).toBe(true);
    expect(addPiece(EMPTY_STACK, 'VALUE_RANGE_FIRST').pieces[0].on).toBe(false);
    for (const key of SORT_PIECE_KEYS) {
      const rule = { id: 'r', nameAr: 'ر', enabled: true, locked: false, blend: 'REPLACE', when: { kind: 'SCHEDULE', schedule: { kind: 'RECURRING', weekdays: [] } }, filters: null, then: [{ action: 'PULL', buckets: ['NEW'], stack: addPiece(EMPTY_STACK, key) }], limits: {}, end: null, oneOff: false };
      expect(validateRule(rule).ok, key).toBe(true);
    }
  });

  it('adding twice, or an unknown piece, changes nothing; adding to «بلا» ends «بلا»', () => {
    const s = stackOf('OLDEST');
    expect(addPiece(s, 'OLDEST')).toBe(s);
    expect(addPiece(s, 'NOPE' as never)).toBe(s);
    expect(addPiece({ none: true, pieces: [] }, 'NEWEST')).toEqual({ none: false, pieces: [expect.objectContaining({ piece: 'NEWEST' })] });
  });

  it('switching a piece off and on keeps its settings', () => {
    const s = setPieceParams(stackOf('TIME_WINDOW'), 'TIME_WINDOW', { from: '20:00', to: '04:00' });
    const back = setPieceOn(setPieceOn(s, 'TIME_WINDOW', false), 'TIME_WINDOW', true);
    expect(back.pieces[0].params).toEqual({ from: '20:00', to: '04:00' });
    expect(setPieceOn(s, 'TIME_WINDOW', true)).toBe(s);
    expect(removePiece(s, 'TIME_WINDOW').pieces).toEqual([]);
  });

  it('reorderStack: the piece at `from` ends at `to`; an impossible drop is the same stack', () => {
    const s = stackOf('OLDEST', 'NEWEST', 'PROMISED_TIME');
    expect(order(reorderStack(s, 0, 2))).toEqual(['NEWEST', 'PROMISED_TIME', 'OLDEST']);
    expect(order(reorderStack(s, 2, 0))).toEqual(['PROMISED_TIME', 'OLDEST', 'NEWEST']);
    for (const [a, b] of [[1, 1], [-1, 0], [0, 3], [0.5, 1]] as const) expect(reorderStack(s, a, b)).toBe(s);
    const none: OrderingStack = { none: true, pieces: [] };
    expect(reorderStack(none, 0, 1)).toBe(none);
  });

  it('Alt+↑/↓ is exactly the drag to the neighbouring place (seeded, 1000 stacks)', () => {
    for (let seed = 1; seed <= 1000; seed++) {
      const r = rngOf(seed);
      const keys = SORT_PIECE_KEYS.filter(() => r.chance(0.6));
      const s = keys.reduce(addPiece, EMPTY_STACK);
      const i = r.int(Math.max(1, s.pieces.length + 1)) - (r.chance(0.1) ? 1 : 0);
      expect(moveByKeyboard(s, i, 'up'), `seed ${seed}`).toEqual(reorderStack(s, i, i - 1));
      expect(moveByKeyboard(s, i, 'down'), `seed ${seed}`).toEqual(reorderStack(s, i, i + 1));
      // never loses or duplicates a piece
      expect(order(moveByKeyboard(s, i, 'down')).sort(), `seed ${seed}`).toEqual(order(s).sort());
    }
  });

  it('the first piece cannot go up and the last cannot go down', () => {
    const s = stackOf('OLDEST', 'NEWEST');
    expect(moveByKeyboard(s, 0, 'up')).toBe(s);
    expect(moveByKeyboard(s, 1, 'down')).toBe(s);
  });
});

describe('the source ranking', () => {
  const none: SourceParams = { ranking: [], excluded: [] };

  it('lists the LIVE sources: ranked first, unranked after them in the live order', () => {
    const pills = sourcePills({ ranking: ['site', 'meta'], excluded: [] }, live);
    expect(pills.map((p) => [p.value, p.state])).toEqual([['site', 'RANKED'], ['meta', 'RANKED'], ['tiktok', 'UNRANKED'], ['wa', 'UNRANKED']]);
    expect(pills[0].labelAr).toBe('الموقع');
  });

  it('a source the live list no longer has is shown by its own key, marked not live — nothing disappears silently', () => {
    const pills = sourcePills({ ranking: ['gone'], excluded: [] }, live);
    expect(pills[0]).toEqual({ value: 'gone', labelAr: 'gone', state: 'RANKED', live: false });
  });

  it('a click excludes without deleting, a second click brings it back (last)', () => {
    const out = toggleSource({ ranking: ['meta', 'site'], excluded: [] }, 'meta');
    expect(out).toEqual({ ranking: ['site'], excluded: ['meta'] });
    expect(sourcePills(out, live).find((p) => p.value === 'meta')?.state).toBe('EXCLUDED');
    expect(toggleSource(out, 'meta')).toEqual({ ranking: ['site', 'meta'], excluded: [] });
    expect(toggleSource(none, 'tiktok')).toEqual({ ranking: [], excluded: ['tiktok'] });
  });

  it('a source ranked twice, or ranked and excluded, is impossible by construction', () => {
    expect(sourceParamsOf({ ranking: ['a', 'a', 'b'], excluded: ['b', 'b', 'c'] })).toEqual({ ranking: ['a'], excluded: ['b', 'c'] });
    expect(sourceParamsOf({ ranking: 'x', excluded: [1] })).toEqual({ ranking: [], excluded: [] });
  });

  it('a drop among the pills in play: the moved one ends at `to`, what sits before the last ranked becomes ranked', () => {
    const p: SourceParams = { ranking: ['meta', 'site'], excluded: ['wa'] };
    expect(reorderSources(p, live, 1, 0)).toEqual({ ranking: ['site', 'meta'], excluded: ['wa'] });
    expect(reorderSources(p, live, 2, 0)).toEqual({ ranking: ['tiktok', 'meta', 'site'], excluded: ['wa'] });
    expect(reorderSources(p, live, 0, 5)).toBe(p);
    expect(reorderSources(p, live, 1, 1)).toBe(p);
  });

  it('seeded: any sequence of clicks and drops keeps the two lists disjoint and without a repeat, and never loses a source', () => {
    for (let seed = 1; seed <= 600; seed++) {
      const r = rngOf(seed);
      let p: SourceParams = { ranking: [], excluded: [] };
      for (let step = 0; step < 12; step++) {
        const before = new Set([...p.ranking, ...p.excluded]);
        p = r.chance(0.5) ? toggleSource(p, r.pick(live).value) : reorderSources(p, live, r.int(5), r.int(5));
        const all = [...p.ranking, ...p.excluded];
        expect(new Set(all).size, `seed ${seed}`).toBe(all.length);
        for (const s of before) expect(all, `seed ${seed}`).toContain(s);
      }
    }
  });
});
