import { NextResponse } from 'next/server';
import { z } from 'zod';
import { db } from '@/lib/db';
import { requireContext } from '@/lib/geo-context';
import { can } from '@/lib/authorization';
import { apiErrorResponse } from '@/lib/api-error';
import { logAudit } from '@/lib/audit';
import { rateLimit } from '@/lib/rate-limit';
import { catalogItem } from '@/lib/permission-catalog';
import { requireModeSwitch, requireRulesView } from '@/lib/confirmation-center/rules-doors';
import { conflictsOfStored, readDoorContext } from '@/lib/confirmation-center/rules-engine/door-context';
import { EngineUnreadable, changeStoreEngine, engineAt, readEngineDocument, setEngineSwitch } from '@/lib/confirmation-center/rules-engine/storage';

/**
 * GET/PUT /api/settings/confirmation-center/rules-engine/switch — THE ENGINE'S ONE SWITCH, FOR THE CURRENT STORE (RE2a1). Same shape and same key as the girls'
 * flow switch beside it (`../../agent-flow`): no new permission.
 *
 *  · GET (`confirmation.rules_view`) → whether the engine is on in this store, and whether the viewer may move it.
 *  · PUT { enabled } (`rules_view` AND `confirmation.mode_switch`) → at once, under the settings row lock, in every version the store keeps (`setEngineSwitch`).
 *    TURNING IT ON is refused (409 `RULE_CONFLICTS`, nothing written) while the stored document — in force or pending — has an ERROR conflict against today's desk.
 *    TURNING IT OFF is one press with no check at all: «إطفاء» must never be refused because some rule is wrong. Saying the value it already has writes nothing.
 *    One audit row per change (`RULES_ENGINE_SWITCHED`): who, the store, from and to. Only `enabled` moves; no rule and no version is added.
 */

const PRESSES_PER_WINDOW = 30;
const WINDOW_MS = 60_000;
const TOO_MANY = 'طلبات كتير ورا بعض — استنّى دقيقة وجرّب';
const BAD_BODY_AR = 'الاختيار لازم يكون تشغيل أو إطفاء بس.';
const UNREADABLE_AR = 'قواعد المحرك الجديد المحفوظة لهالمتجر مش مفهومة لهالنسخة من النظام، فالمحرك مطفي وما بنكتب فوقها. راجع المبرمج.';
const CONFLICTS_AR = 'ما انشغّل المحرك: في تعارض بالقواعد المحفوظة. صلّح كل تعارض وجرّب.';
const SWITCH_KEY = 'confirmation.mode_switch';
const Body = z.strictObject({ enabled: z.boolean() });

const refuse = (status: number, code: string, errorAr: string, extra: Record<string, unknown> = {}) => NextResponse.json({ error: errorAr, errorAr, code, ...extra }, { status });

function limited(key: string) {
  const limit = rateLimit(key, PRESSES_PER_WINDOW, WINDOW_MS);
  return limit.allowed ? null : NextResponse.json({ error: TOO_MANY, errorAr: TOO_MANY, code: 'RATE_LIMITED' }, { status: 429, headers: { 'Retry-After': String(limit.retryAfterSec) } });
}

const answer = (storeId: string, enabled: boolean, canSwitch: boolean, unreadable: boolean) => ({
  rulesEngineSwitch: { storeId, enabled, canSwitch, unreadable, switchKeyLabel: catalogItem(SWITCH_KEY)?.ar ?? SWITCH_KEY },
});

export async function GET() {
  try {
    const { user, companyId, storeId } = await requireContext();
    const viewer = await requireRulesView();
    const slow = limited(`confirmation-rules-engine-switch:${user.id}`);
    if (slow) return slow;

    const { doc, unreadable } = await readEngineDocument(db, companyId, storeId);
    return NextResponse.json(answer(storeId, !unreadable && engineAt(doc, Date.now()).inForce.enabled, can(viewer, SWITCH_KEY), unreadable));
  } catch (error) {
    return apiErrorResponse(error);
  }
}

export async function PUT(req: Request) {
  try {
    const { user, companyId, storeId, country } = await requireContext();
    await requireModeSwitch();
    const slow = limited(`confirmation-rules-engine-switch-save:${user.id}`);
    if (slow) return slow;
    if (!storeId) return refuse(400, 'STORE_REQUIRED', 'اختار متجر من فوق أول.');

    const body = Body.safeParse(await req.json().catch(() => null));
    if (!body.success) return refuse(400, 'INVALID_ENGINE_SWITCH', BAD_BODY_AR, { field: 'enabled' });
    const { enabled } = body.data;

    const now = new Date();
    // The desk is read before the lock; the document is judged inside it, as it is stored at that moment. Turning OFF reads neither.
    const context = enabled ? await readDoorContext({ companyId, storeId, country, seesNames: false, now }) : null;
    let from = false;
    let refused: ReturnType<typeof conflictsOfStored> | null = null;
    const { written } = await changeStoreEngine(db, companyId, storeId, (stored) => {
      from = stored?.current.enabled ?? false;
      refused = null;
      if (from === enabled) return null;
      if (enabled && context) {
        const judged = conflictsOfStored(stored, context, now);
        if ([...judged.inForce, ...judged.pending].some((c) => c.severity === 'ERROR')) {
          refused = judged;
          return null;
        }
      }
      return setEngineSwitch(stored, enabled, now.getTime(), user.id);
    });
    const judged = refused as ReturnType<typeof conflictsOfStored> | null;
    if (judged) return refuse(409, 'RULE_CONFLICTS', CONFLICTS_AR, { conflicts: [...judged.inForce, ...judged.pending].filter((c) => c.severity === 'ERROR') });
    if (written) {
      await logAudit({
        companyId, userId: user.id, action: 'RULES_ENGINE_SWITCHED', entity: 'Store', entityId: storeId,
        previousData: { rulesEngine: from }, newData: { rulesEngine: enabled },
      });
    }
    return NextResponse.json(answer(storeId, enabled, true, false));
  } catch (error) {
    if (error instanceof EngineUnreadable) return refuse(409, 'CENTER_UNREADABLE', UNREADABLE_AR);
    return apiErrorResponse(error);
  }
}
