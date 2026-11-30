import { NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { requireContext } from '@/lib/geo-context';
import { can } from '@/lib/authorization';
import { apiErrorResponse } from '@/lib/api-error';
import { logAudit } from '@/lib/audit';
import { rateLimit } from '@/lib/rate-limit';
import { catalogItem } from '@/lib/permission-catalog';
import { findConflicts, type CenterAgent, type CenterConflict } from '@/lib/confirmation-center/conflicts';
import { readDeskAgents, readOfferPrices } from '@/lib/confirmation-center/desk-context';
import { requireModeSwitch, requireRulesView } from '@/lib/confirmation-center/rules-doors';
import { readModeSince, readRoutingWindows } from '@/lib/confirmation-center/rules-view';
import { CENTER_MODES, MANUAL_SUB_MODES, type CenterMode, type CenterSettings, type ManualSubMode } from '@/lib/confirmation-center/settings-model';
import { CenterUnreadable, centerAt, changeStoreCenter, documentWithMode, readStoreCenter } from '@/lib/confirmation-center/store-settings';

/**
 * GET/PUT /api/settings/confirmation-center/mode — «شغّال هلّق» AND ITS SWITCH, for the current store (the prompt's 2.3; the
 * distribution screen's mode bar and the indicator of every confirmation screen of the owner and the supervisor read it).
 *
 *  · GET (`confirmation.rules_view`) → the mode in force, the manual sub-mode, since when, and whether the viewer may switch.
 *  · PUT { mode, manualSubMode } (`confirmation.rules_view` AND `confirmation.mode_switch` — editing the rules is NOT needed) →
 *    at once, under the settings row lock, in every version the store keeps (`documentWithMode`): the saved rules are kept, a
 *    waiting change stays waiting, and «رجّع» of a rule does not undo the switch. Refused only for a contradiction the new
 *    mode would ADD (a way out to «يدوي» is never shut by some other broken rule). One audit row: who, when, from, to.
 *    The same value writes nothing. The confirm step is the screen's.
 */

const PRESSES_PER_WINDOW = 30;
const WINDOW_MS = 60_000;
const TOO_MANY = 'طلبات كتير ورا بعض — استنّى دقيقة وجرّب';
const BAD_AR = 'وضع التوزيع: بالقواعد، أو يدوي (المشرف بيوزّع / البنات بيختاروا)، أو ذكي.';
const CONFLICTS_AR = 'هالتبديل بيعمل تعارض بالقواعد، فما تبدّل إشي.';
const UNREADABLE_AR = 'إعدادات هالمتجر المحفوظة مش مفهومة لهالنسخة من النظام، فما بنكتب فوقها. راجع المبرمج.';
const SWITCH_KEY = 'confirmation.mode_switch';

function refuse(status: number, code: string, errorAr: string, extra: Record<string, unknown> = {}) {
  return NextResponse.json({ error: errorAr, errorAr, code, ...extra }, { status });
}

function limited(key: string) {
  const limit = rateLimit(key, PRESSES_PER_WINDOW, WINDOW_MS);
  return limit.allowed ? null : NextResponse.json({ error: TOO_MANY, errorAr: TOO_MANY, code: 'RATE_LIMITED' }, { status: 429, headers: { 'Retry-After': String(limit.retryAfterSec) } });
}

async function answer(companyId: string, storeId: string, settings: Pick<CenterSettings, 'mode' | 'manualSubMode'>, canSwitch: boolean) {
  let since: string | null = null;
  try {
    since = await readModeSince(companyId, storeId, settings.mode, new Date());
  } catch {
    since = null;
  }
  return NextResponse.json({
    centerMode: { storeId, mode: settings.mode, manualSubMode: settings.manualSubMode, since, canSwitch, switchKeyLabel: catalogItem(SWITCH_KEY)?.ar ?? SWITCH_KEY },
  });
}

export async function GET() {
  try {
    const { user, companyId, storeId } = await requireContext();
    const viewer = await requireRulesView();
    const slow = limited(`confirmation-mode:${user.id}`);
    if (slow) return slow;
    const { doc } = await readStoreCenter(db, companyId, storeId);
    return await answer(companyId, storeId, centerAt(doc, Date.now()).rule, can(viewer, SWITCH_KEY));
  } catch (error) {
    return apiErrorResponse(error);
  }
}

export async function PUT(req: Request) {
  try {
    const { user, companyId, storeId, country } = await requireContext();
    const editor = await requireModeSwitch();
    const slow = limited(`confirmation-mode-save:${user.id}`);
    if (slow) return slow;
    if (!storeId) return refuse(400, 'STORE_REQUIRED', 'اختار متجر من فوق أول.');

    const body = (await req.json().catch(() => null)) as { mode?: unknown; manualSubMode?: unknown } | null;
    const mode = (CENTER_MODES as readonly unknown[]).includes(body?.mode) ? (body!.mode as CenterMode) : null;
    if (!mode) return refuse(400, 'INVALID_MODE', BAD_AR, { field: 'mode' });
    const sub = body!.manualSubMode;
    if (sub !== undefined && !(MANUAL_SUB_MODES as readonly unknown[]).includes(sub)) return refuse(400, 'INVALID_MODE', BAD_AR, { field: 'manualSubMode' });

    const now = Date.now();
    const seesNames = can(editor, 'users.view');
    const desk = await readDeskAgents(companyId, storeId, country);
    const agents: CenterAgent[] = seesNames ? desk : desk.map((a, i) => ({ ...a, name: `الموظفة رقم ${i + 1} بالدور` }));
    const seen = centerAt((await readStoreCenter(db, companyId, storeId)).doc, now).rule;
    const offers = await readOfferPrices(companyId, seen.winback?.discounts.map((d) => d.offerId) ?? []);
    const routing = await readRoutingWindows({ companyId, storeId, now: new Date(now), timezone: country.timezone });

    let from: { mode: CenterMode; manualSubMode: ManualSubMode } = { mode: seen.mode, manualSubMode: seen.manualSubMode };
    let to = from;
    let added: CenterConflict[] = [];
    const { written } = await changeStoreCenter(companyId, storeId, (stored) => {
      const inForce = centerAt(stored, now).rule;
      from = { mode: inForce.mode, manualSubMode: inForce.manualSubMode };
      to = { mode, manualSubMode: (sub as ManualSubMode | undefined) ?? inForce.manualSubMode };
      added = [];
      if (from.mode === to.mode && from.manualSubMode === to.manualSubMode) return null;
      const judge = (x: CenterSettings) => findConflicts(x, { agents, offers, routing });
      const had = new Set(judge(inForce).map((c) => `${c.code}|${c.messageAr}`));
      added = judge({ ...inForce, ...to }).filter((c) => !had.has(`${c.code}|${c.messageAr}`));
      if (added.length > 0) return null;
      return documentWithMode(stored, to, now, user.id);
    });
    if (added.length > 0) return refuse(409, 'RULE_CONFLICTS', CONFLICTS_AR, { conflicts: added });
    if (written) {
      await logAudit({
        companyId, userId: user.id, action: 'CONFIRMATION_MODE_SWITCHED', entity: 'Store', entityId: storeId,
        previousData: from, newData: { modeFrom: from.mode, modeTo: to.mode, subModeFrom: from.manualSubMode, subModeTo: to.manualSubMode, effectiveAt: new Date(now).toISOString() },
      });
    }
    return await answer(companyId, storeId, to, true);
  } catch (error) {
    if (error instanceof CenterUnreadable) return refuse(409, 'CENTER_UNREADABLE', UNREADABLE_AR);
    return apiErrorResponse(error);
  }
}
