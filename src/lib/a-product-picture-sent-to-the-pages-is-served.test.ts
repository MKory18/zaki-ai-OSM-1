import { Readable } from 'node:stream';
import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * A PRODUCT'S PICTURE HANDED TO ANOTHER SYSTEM IS SERVED TO ITS VISITORS.
 *
 * The landing door sends a product's main picture as `/api/public/media/<owner>/<file>` to pages on another domain. The public
 * route answered only for a product whose store had THIS system's storefront open, so a store that sells through those pages
 * alone had a broken picture on every one of them.
 */

interface Product { id: string; companyId: string; status: string; image: string | null; storeId: string; store: { status: string; isTest: boolean; countryId: string; storefrontEnabled: boolean } }
interface Key { companyId: string; scopes: string; revokedAt: Date | null; expiresAt: Date | null; countryId: string | null; storeId: string | null }

const { rows, db, readStoredFile } = vi.hoisted(() => {
  const rows = { products: [] as unknown[], keys: [] as unknown[] };
  /** The where-shapes these two reads use, judged as the database would; anything else is a failure, not a match. */
  const matches = (row: Record<string, unknown> | null | undefined, where: Record<string, unknown>): boolean =>
    Object.entries(where).every(([field, want]) => {
      if (field === 'AND') return (want as Record<string, unknown>[]).every((w) => matches(row, w));
      if (field === 'OR') return (want as Record<string, unknown>[]).some((w) => matches(row, w));
      const have = row?.[field];
      if (want === null || typeof want !== 'object' || want instanceof Date) return (have ?? null) === want;
      const op = want as Record<string, unknown>;
      if ('endsWith' in op) return typeof have === 'string' && have.endsWith(op.endsWith as string);
      if ('contains' in op) return typeof have === 'string' && have.includes(op.contains as string);
      if ('gt' in op) return have instanceof Date && have > (op.gt as Date);
      if (['in', 'not', 'equals', 'some'].some((k) => k in op)) throw new Error(`unjudged condition on ${field}`);
      return matches(have as Record<string, unknown>, op);
    });
  const all = (list: () => unknown[]) => vi.fn(async (args: { where: Record<string, unknown> }) => list().filter((r) => matches(r as Record<string, unknown>, args.where)));
  const first = (list: () => unknown[]) => vi.fn(async (args: { where: Record<string, unknown> }) => list().find((r) => matches(r as Record<string, unknown>, args.where)) ?? null);
  return {
    rows,
    db: { landingPage: { findFirst: vi.fn(async () => null) }, product: { findFirst: first(() => rows.products) }, systemToken: { findMany: all(() => rows.keys) } },
    readStoredFile: vi.fn(),
  };
});

vi.mock('./db', () => ({ db }));
vi.mock('@/lib/db', () => ({ db }));
vi.mock('@/lib/storage', () => ({ readStoredFile: (...a: unknown[]) => readStoredFile(...a), isSafeStorageKey: (k: string) => !k.includes('..') }));
vi.mock('@/lib/landing-pages', () => ({ verifyPreviewToken: async () => null }));

import { publicizeMedia } from './public-media';
import { forgetPublicMedia } from './public-media-server';
import { GET } from '@/app/api/public/media/[...parts]/route';

const CO = 'e4fcc15a-05de-48e5-80d9-37bfd191adae';
const PRODUCT = '22222222-2222-4222-8222-222222222222';
const COPY = '44444444-4444-4444-8444-444444444444';
const FILE = '77fca75e-9831-4147-b8ef-9431e970e963.webp';
const OLD = '99999999-aaaa-4bbb-8ccc-dddddddddddd.webp';
const stored = (file = FILE) => `/api/media/companies/${CO}/products/${PRODUCT}/${file}`;

const product = (over: Partial<Product> = {}, store: Partial<Product['store']> = {}): Product => ({
  id: PRODUCT, companyId: CO, status: 'ACTIVE', image: stored(), storeId: 's1',
  store: { status: 'ACTIVE', isTest: false, countryId: 'jo', storefrontEnabled: false, ...store },
  ...over,
});
const key = (over: Partial<Key> = {}): Key => ({ companyId: CO, scopes: '["products.read","orders.create"]', revokedAt: null, expiresAt: new Date(Date.now() + 86_400_000), countryId: null, storeId: null, ...over });

/** Ask for the address the landing door builds out of a stored picture. */
const visit = async (image: string = stored()) => {
  forgetPublicMedia();
  const parts = publicizeMedia(image).replace('/api/public/media/', '').split('/');
  return (await GET(new Request(`http://localhost/api/public/media/${parts.join('/')}`), { params: Promise.resolve({ parts }) })).status;
};

beforeEach(() => {
  vi.clearAllMocks();
  rows.products = [product()];
  rows.keys = [key()];
  delete process.env.PUBLIC_MEDIA_STRICT;
  readStoredFile.mockImplementation(async () => ({ stream: Readable.from([Buffer.from('img')]), mimeType: 'image/webp', size: 3 }));
});

describe('the main picture of a product on sale, with a live key that is sent it', () => {
  it('is served to a visitor with no session, though this system’s storefront is shut', async () => {
    expect(await visit()).toBe(200);
    expect(readStoredFile).toHaveBeenCalledWith(`companies/${CO}/products/${PRODUCT}/${FILE}`);
  });

  it.each([['of its country', { countryId: 'jo' }], ['of its store', { countryId: 'jo', storeId: 's1' }], ['that never expires', { expiresAt: null }]])('a key %s serves it', async (_what, over) => {
    rows.keys = [key(over)];
    expect(await visit()).toBe(200);
  });

  it('is served from the folder it lives in when a copied product shows another’s picture', async () => {
    rows.products = [product({ id: COPY })];
    expect(await visit()).toBe(200);
  });

  it('is served under the strict rule too', async () => {
    process.env.PUBLIC_MEDIA_STRICT = 'on';
    expect(await visit()).toBe(200);
  });
});

describe('and nothing else is opened', () => {
  it.each<[string, () => void]>([
    ['no key at all', () => { rows.keys = []; }],
    ['a stopped key', () => { rows.keys = [key({ revokedAt: new Date() })]; }],
    ['an expired key', () => { rows.keys = [key({ expiresAt: new Date(Date.now() - 1000) })]; }],
    ['a key of another country', () => { rows.keys = [key({ countryId: 'sy' })]; }],
    ['a key of another store', () => { rows.keys = [key({ countryId: 'jo', storeId: 's2' })]; }],
    ['a key that reads no products', () => { rows.keys = [key({ scopes: '["orders.read"]' })]; }],
    ['a key whose scopes cannot be read', () => { rows.keys = [key({ scopes: 'products.read' })]; }],
    ['another company’s key', () => { rows.keys = [key({ companyId: 'other' })]; }],
    ['a product that is not on sale', () => { rows.products = [product({ status: 'INACTIVE' })]; }],
    ['a store that is closed', () => { rows.products = [product({}, { status: 'CLOSED' })]; }],
    ['a test store', () => { rows.products = [product({}, { isTest: true })]; }],
    ['a product of another company pointing into this one’s folder', () => { rows.products = [product({ companyId: 'other' })]; rows.keys = [key({ companyId: 'other' })]; }],
  ])('%s: 404, and the file is never read', async (_what, make) => {
    make();
    expect(await visit()).toBe(404);
    expect(readStoredFile).not.toHaveBeenCalled();
  });

  it('a file in the folder that is no longer the product’s picture stays private', async () => {
    expect(await visit(stored(OLD))).toBe(404);
    expect(readStoredFile).not.toHaveBeenCalled();
  });
});
