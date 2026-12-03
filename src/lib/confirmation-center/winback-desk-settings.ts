import type { Prisma } from '@prisma/client';
import type { db as Db } from '../db';
import { validateWinbackPause, type WinbackPause } from './rules-engine/model';

type Client = Prisma.TransactionClient | typeof Db;

/**
 * ═══════════════════════════════════════════════════════════════════════
 * THE SETTINGS OF «THE WIN-BACK ON THE SAME CARD», IN A KEY OF THEIR OWN (the owner, 3/12). Server only.
 *
 * ADDITIVE, SO A ROLLBACK COSTS NOTHING: `Company.settings.confirmationWinbackDesk`, per store. No older key is renamed, reshaped or written — an older build reads the
 * rules engine's document exactly as it knows it, never sees this key, and writes it back as it found it with every other key; deploy again and it is read as it was left.
 *
 *  · `enabled` — the feature's one switch: her private list through the pull button, the price at the pick, the win-back facts on «طلباتي», the auto-pause. Nothing saved
 *    = on. OFF is those as they were before the feature, with no rollback. What stays either way: a win-back is never dealt as an ordinary order, and one open win-back per
 *    customer. Its «لا يرد», appointments and return have no setting here: they are every order's.
 *  · `pause` — nothing saved = off.
 *
 * A value this build cannot read FAILS CLOSED: the feature stands down and nothing writes over it. A field it does not know is left alone.
 * ═══════════════════════════════════════════════════════════════════════
 */
export const WINBACK_DESK_SETTINGS_KEY = 'confirmationWinbackDesk';

export interface WinbackDeskSettings {
  enabled: boolean;
  pause: WinbackPause | null;
  /** Something is stored for this store. */
  saved: boolean;
  unreadable: boolean;
}

export type WinbackDeskPatch = Partial<{ enabled: boolean; pause: WinbackPause }>;

export class WinbackDeskUnreadable extends Error {
  constructor() {
    super('WINBACK_DESK_UNREADABLE');
    this.name = 'WinbackDeskUnreadable';
  }
}

type Raw = Record<string, unknown>;
const isObject = (v: unknown): v is Raw => typeof v === 'object' && v !== null && !Array.isArray(v);

const BROKEN: WinbackDeskSettings = { enabled: false, pause: null, saved: true, unreadable: true };

/** The whole settings text as an object; null when it is not one. Nothing saved is an empty object. */
function wholeOf(text: string | null | undefined): Raw | null {
  if (!text) return {};
  try {
    const parsed: unknown = JSON.parse(text);
    return isObject(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

/** The parts of the key down to one store's value. Absent is empty at every level; anything else that is not an object is unreadable. */
function partsOf(all: Raw, storeId: string): { root: Raw; stores: Raw; own: Raw } | null {
  const root = all[WINBACK_DESK_SETTINGS_KEY] ?? {};
  if (!isObject(root)) return null;
  const stores = root.stores ?? {};
  if (!isObject(stores)) return null;
  const own = stores[storeId] ?? {};
  return isObject(own) ? { root, stores, own } : null;
}

/** One store's value, read field by field: only the fields this build knows are judged. */
function readOwn(own: Raw): WinbackDeskSettings {
  const { enabled, pause } = own;
  if (enabled !== undefined && typeof enabled !== 'boolean') return BROKEN;
  const held = pause === undefined ? null : isObject(pause) ? validateWinbackPause({ enabled: pause.enabled, newWaiting: pause.newWaiting }) : false;
  if (held === false || (held && !held.ok)) return BROKEN;
  return { enabled: enabled !== false, pause: held?.ok ? held.value : null, saved: Object.keys(own).length > 0, unreadable: false };
}

export function winbackDeskOf(settings: string | null | undefined, storeId: string): WinbackDeskSettings {
  const all = wholeOf(settings);
  const parts = all && partsOf(all, storeId);
  return parts ? readOwn(parts.own) : BROKEN;
}

/** Not cached: «إطفاء» reaches the very next request. A database failure throws. */
export async function readWinbackDesk(client: Client, companyId: string, storeId: string): Promise<WinbackDeskSettings> {
  const company = await client.company.findUnique({ where: { id: companyId }, select: { settings: true } });
  return winbackDeskOf(company?.settings, storeId);
}

/**
 * Change one store's value under the company's settings row lock. `next` gets it as stored now and answers the fields to set, or null to write nothing; saying what is
 * stored writes nothing either. Every other key, store and field is written back as it was read. Throws rather than write over what it cannot read.
 */
export function changeWinbackDesk(
  client: typeof Db,
  companyId: string,
  storeId: string,
  next: (stored: WinbackDeskSettings) => WinbackDeskPatch | null
): Promise<{ written: boolean; before: WinbackDeskSettings; after: WinbackDeskSettings }> {
  return client.$transaction(async (tx) => {
    const rows = await tx.$queryRaw<{ settings: string | null }[]>`
      SELECT "settings" FROM "companies" WHERE "id" = ${companyId} FOR UPDATE`;
    const all = wholeOf(rows[0]?.settings);
    const parts = all && partsOf(all, storeId);
    const before = parts ? readOwn(parts.own) : BROKEN;
    if (!all || !parts || before.unreadable) throw new WinbackDeskUnreadable();
    const patch = next(before);
    const changed = !!patch && Object.entries(patch).some(([key, value]) => JSON.stringify(parts.own[key]) !== JSON.stringify(value));
    if (!changed) return { written: false, before, after: before };
    const own = { ...parts.own, ...patch };
    all[WINBACK_DESK_SETTINGS_KEY] = { ...parts.root, v: 1, stores: { ...parts.stores, [storeId]: own } };
    await tx.company.update({ where: { id: companyId }, data: { settings: JSON.stringify(all) } });
    return { written: true, before, after: readOwn(own) };
  });
}
