import { beforeEach, describe, expect, it, vi } from 'vitest';

/** RE2e — `readCandidates`: the default order is the one every caller had (newest first, byte for byte); «oldest» is the list page's own order, asked for by the backlog release only. */
const m = vi.hoisted(() => ({ ask: vi.fn() }));
vi.mock('./db', () => ({ db: { order: { findMany: async (a: unknown) => (m.ask(a), []) } } }));

import { BULK_SCAN, readCandidates } from './winback-bulk';
import { WINBACK_ORDER_BY } from './winback-filters';

beforeEach(() => vi.clearAllMocks());

describe('readCandidates order', () => {
  it('default and «newest»: createdAt desc, id desc — as before', async () => {
    await readCandidates({ companyId: 'c1' }, 10);
    await readCandidates({ companyId: 'c1' }, 10, 'newest');
    for (const call of m.ask.mock.calls) expect(call[0]).toMatchObject({ orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 10 });
    await readCandidates({ companyId: 'c1' });
    expect(m.ask.mock.calls[2]?.[0].take).toBe(BULK_SCAN);
  });

  it('«oldest» is exactly the list page’s WINBACK_ORDER_BY', async () => {
    await readCandidates({ companyId: 'c1' }, 10, 'oldest');
    expect(m.ask.mock.calls[0]?.[0].orderBy).toEqual(WINBACK_ORDER_BY);
  });
});
