import { NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { requireContext } from '@/lib/geo-context';
import { can } from '@/lib/authorization';
import { apiErrorResponse } from '@/lib/api-error';
import { logAudit } from '@/lib/audit';
import { rateLimit } from '@/lib/rate-limit';
import { nextWorkStart } from '@/lib/confirmation-rule-settings';
import { versionedAfterCancel, versionedAfterSave } from '@/lib/versioned-settings';
import { findConflicts, type CenterAgent, type CenterConflict, type OfferPrice } from '@/lib/confirmation-center/conflicts';
import { readDeskAgents, readOfferPrices } from '@/lib/confirmation-center/desk-context';
import { CENTER_RANGES, CENTER_SETTINGS_TODAY, agentFlowOf, validateCenterSettings, withAgentFlow, type CenterSettings } from '@/lib/confirmation-center/settings-model';
import { requireRulesEdit, requireRulesView } from '@/lib/confirmation-center/rules-doors';
import { CenterUnreadable, centerAt, changeStoreCenter, readStoreCenter, type CenterDocument } from '@/lib/confirmation-center/store-settings';

/**
 * GET/PUT/POST /api/settings/confirmation-center — the confirmation centre's settings OF THE CURRENT STORE («بهالمتجر»), stage 1 of the rebuild. INERT: no pull,
 * job or screen reads them yet, and a store nobody saved anything for is today. Seen with `confirmation.rules_view`; changed with it and
 * `confirmation.rules_edit`; a change that moves the distribution mode (or the manual sub-mode) needs `confirmation.mode_switch` as well (the owner, 30/11:
 * these doors asked `settings.view` / `settings.manage` before, and the migration gave the new boxes to exactly those holders).
 * The girls' flow (`agentFlow`) is NOT moved here: a save and «رجّع» keep the store's own value (`…/confirmation-center/agent-flow` moves it).
 *
 *  · GET  → the settings in force, the pending change, the versions, what contradicts the rules NOW (the desk may have changed since the save), the desk in turn
 *           order, and when «بداية الدوام الجاي» is.
 *  · PUT  { settings, when: 'NOW' | 'NEXT_WORK_START' } → the shape (400), then the contradictions (409 `RULE_CONFLICTS`, every one with its scope; nothing
 *           stored). The moment is the SERVER's. A pending change is judged here, before it can ever start.
 *  · POST { action: 'revert', version?, when? } → cancel the pending change, or bring a version back — judged again against today's desk and offers.
 * One audit row per change: who, when, the store, the mode from and to, and the whole value before and after.
 *
 * Names are answered only with `users.view` (as «مين مربوطة» does); without it a person is her turn's number.
 */

type Body = Record<string, unknown> | null;
const WHEN = ['NOW', 'NEXT_WORK_START'] as const;
type When = (typeof WHEN)[number];

const READS_PER_WINDOW = 30;
const WINDOW_MS = 60_000;
const TOO_MANY = 'طلبات كتير ورا بعض — استنّى دقيقة وجرّب';
const WHEN_AR = 'وقت السريان لازم يكون «هلق» أو «من بداية الدوام الجاي».';
const CONFLICTS_AR = 'في تعارض بالقواعد، فما انحفظ إشي. صلّح كل تعارض وجرّب.';
const UNREADABLE_AR = 'إعدادات هالمتجر المحفوظة مش مفهومة لهالنسخة من النظام، فما بنكتب فوقها. راجع المبرمج.';
const MODE_KEY = 'confirmation.mode_switch';
const MODE_FORBIDDEN_AR = 'تبديل وضع التوزيع بدو صلاحية «تبديل وضع التوزيع» من «الصلاحيات». ما انحفظ إشي.';
const NOT_ACTING_AR = 'هالإعدادات بتنحفظ وبتنفحص، بس السحب لسا ما بيقراها. بتشتغل بالمرحلة الجاية.';

function refuse(status: number, code: string, errorAr: string, extra: Record<string, unknown> = {}) {
  return NextResponse.json({ error: errorAr, errorAr, code, ...extra }, { status });
}

function limited(key: string) {
  const limit = rateLimit(key, READS_PER_WINDOW, WINDOW_MS);
  return limit.allowed ? null : NextResponse.json({ error: TOO_MANY, errorAr: TOO_MANY, code: 'RATE_LIMITED' }, { status: 429, headers: { 'Retry-After': String(limit.retryAfterSec) } });
}

function whenOf(raw: unknown, fallback: When): When | null {
  if (raw === undefined) return fallback;
  return (WHEN as readonly unknown[]).includes(raw) ? (raw as When) : null;
}

/** Does writing `next` move how orders are handed out — against what is in force, or against the change waiting for its moment? */
function movesTheMode(next: CenterSettings, was: ReturnType<typeof centerAt>): boolean {
  const differs = (a: CenterSettings) => a.mode !== next.mode || a.manualSubMode !== next.manualSubMode;
  return differs(was.rule) || (was.pending !== null && differs(was.pending.rule));
}

const offerIdsOf = (settings: readonly CenterSettings[]) => settings.flatMap((s) => s.winback?.discounts.map((d) => d.offerId) ?? []);

/** The desk as the viewer may read it: names with `users.view`, else the turn's number — in the conflicts' sentences too. */
const asSeenBy = (agents: CenterAgent[], seesNames: boolean): CenterAgent[] =>
  seesNames ? agents : agents.map((a, i) => ({ ...a, name: `الموظفة رقم ${i + 1} بالدور` }));

async function answer(args: {
  companyId: string;
  storeId: string;
  doc: CenterDocument | null;
  unreadable: boolean;
  agents: CenterAgent[];
  offers?: OfferPrice[];
  nowMs: number;
  nextStart: Date;
}) {
  const { rule: inForce, pending } = centerAt(args.doc, args.nowMs);
  const offers = args.offers ?? (await readOfferPrices(args.companyId, offerIdsOf([inForce, ...(pending ? [pending.rule] : [])])));
  const judge = (settings: CenterSettings): CenterConflict[] => findConflicts(settings, { agents: args.agents, offers });
  return {
    confirmationCenter: {
      storeId: args.storeId,
      settings: inForce,
      conflicts: judge(inForce),
      pending: pending ? { settings: pending.rule, effectiveAt: pending.effectiveAt, byUserId: pending.byUserId, conflicts: judge(pending.rule) } : null,
      previous: (args.doc?.previous ?? []).map((p, version) => ({ version, settings: p.rule, replacedAt: p.replacedAt, byUserId: p.byUserId })),
      savedAt: args.doc?.savedAt ?? null,
      byUserId: args.doc?.byUserId ?? null,
      unreadable: args.unreadable,
      today: CENTER_SETTINGS_TODAY,
      ranges: CENTER_RANGES,
      agents: args.agents.map((a) => ({ id: a.id, name: a.name, workFrom: a.workFrom, workTo: a.workTo })),
      nextWorkStart: args.nextStart.toISOString(),
      actingYet: false,
      notActingYetAr: NOT_ACTING_AR,
    },
  };
}

export async function GET() {
  try {
    const { user, companyId, storeId, country } = await requireContext();
    const viewer = await requireRulesView();
    const slow = limited(`confirmation-center:${user.id}`);
    if (slow) return slow;

    const now = Date.now();
    const stored = await readStoreCenter(db, companyId, storeId);
    const agents = asSeenBy(await readDeskAgents(companyId, storeId, country), can(viewer, 'users.view'));
    return NextResponse.json({
      ...(await answer({ companyId, storeId, doc: stored.doc, unreadable: stored.unreadable, agents, nowMs: now, nextStart: nextWorkStart(new Date(now), country) })),
      canEdit: can(viewer, 'confirmation.rules_edit'),
      canSwitchMode: can(viewer, MODE_KEY),
    });
  } catch (error) {
    return apiErrorResponse(error);
  }
}

export async function PUT(req: Request) {
  try {
    const { user, companyId, storeId, country } = await requireContext();
    const editor = await requireRulesEdit();
    const slow = limited(`confirmation-center-save:${user.id}`);
    if (slow) return slow;

    const body = (await req.json().catch(() => null)) as Body;
    const checked = validateCenterSettings(body && typeof body === 'object' ? body.settings : undefined);
    if (!checked.ok) return refuse(400, 'INVALID_CENTER_SETTINGS', checked.errorAr, { field: checked.field });
    const when = whenOf(body?.when, 'NEXT_WORK_START');
    if (!when) return refuse(400, 'INVALID_WHEN', WHEN_AR, { field: 'when' });

    const agents = asSeenBy(await readDeskAgents(companyId, storeId, country), can(editor, 'users.view'));
    const offers = await readOfferPrices(companyId, offerIdsOf([checked.settings]));
    const conflicts = findConflicts(checked.settings, { agents, offers });
    if (conflicts.length > 0) return refuse(409, 'RULE_CONFLICTS', CONFLICTS_AR, { conflicts });

    const now = Date.now();
    const effectiveAt = when === 'NOW' ? new Date(now) : nextWorkStart(new Date(now), country);
    let before: ReturnType<typeof centerAt> | null = null;
    let saved: CenterSettings = checked.settings;
    let modeRefused = false;
    const { doc } = await changeStoreCenter(companyId, storeId, (stored) => {
      before = centerAt(stored, now);
      // The store's flow stays whatever it is: what the body says about it is not read.
      saved = withAgentFlow(checked.settings, agentFlowOf(before.rule));
      modeRefused = movesTheMode(saved, before) && !can(editor, MODE_KEY);
      if (modeRefused) return null;
      return versionedAfterSave(stored, { rule: saved, effectiveAt, byUserId: user.id }, now, CENTER_SETTINGS_TODAY);
    });
    if (modeRefused) return refuse(403, 'MODE_SWITCH_FORBIDDEN', MODE_FORBIDDEN_AR, { field: 'mode' });

    const was = before as ReturnType<typeof centerAt> | null;
    await logAudit({
      companyId, userId: user.id, action: 'CONFIRMATION_CENTER_CHANGED', entity: 'Store', entityId: storeId,
      previousData: was, newData: { settings: saved, modeFrom: was?.rule.mode ?? null, modeTo: saved.mode, when, effectiveAt: effectiveAt.toISOString() },
    });
    return NextResponse.json(await answer({ companyId, storeId, doc, unreadable: false, agents, nowMs: now, nextStart: nextWorkStart(new Date(now), country) }));
  } catch (error) {
    if (error instanceof CenterUnreadable) return refuse(409, 'CENTER_UNREADABLE', UNREADABLE_AR);
    return apiErrorResponse(error);
  }
}

export async function POST(req: Request) {
  try {
    const { user, companyId, storeId, country } = await requireContext();
    const editor = await requireRulesEdit();
    const slow = limited(`confirmation-center-save:${user.id}`);
    if (slow) return slow;

    const body = (await req.json().catch(() => null)) as Body;
    if (!body || body.action !== 'revert') return refuse(400, 'UNKNOWN_ACTION', 'الطلب لازم يكون «رجّع» بس.');
    const version = body.version;
    if (version !== undefined && !(typeof version === 'number' && Number.isInteger(version) && version >= 0)) {
      return refuse(400, 'INVALID_VERSION', 'رقم النسخة لازم يكون رقم صحيح من القائمة.', { field: 'version' });
    }
    const when = whenOf(body.when, 'NOW');
    if (!when) return refuse(400, 'INVALID_WHEN', WHEN_AR, { field: 'when' });

    const agents = asSeenBy(await readDeskAgents(companyId, storeId, country), can(editor, 'users.view'));
    // Every offer any version names, read before the lock: the version brought back is judged inside it, on the value as stored at that moment.
    const seen = await readStoreCenter(db, companyId, storeId);
    const offers = await readOfferPrices(companyId, offerIdsOf(seen.doc ? [seen.doc.current, ...seen.doc.previous.map((p) => p.rule)] : []));

    const now = Date.now();
    const effectiveAt = when === 'NOW' ? new Date(now) : nextWorkStart(new Date(now), country);
    let before: ReturnType<typeof centerAt> | null = null;
    let did: 'CANCELLED' | 'REVERTED' | null = null;
    let conflicts: CenterConflict[] = [];
    let modeRefused = false;
    const { written, doc } = await changeStoreCenter(companyId, storeId, (stored) => {
      before = centerAt(stored, now);
      did = null;
      conflicts = [];
      modeRefused = false;
      if (version === undefined && before.pending) {
        const cancelled = versionedAfterCancel(stored, now, CENTER_SETTINGS_TODAY);
        modeRefused = cancelled !== null && movesTheMode(cancelled.current, before) && !can(editor, MODE_KEY);
        if (modeRefused) return null;
        did = 'CANCELLED';
        return cancelled;
      }
      const target = stored?.previous[version ?? 0];
      if (!target) return null;
      // «رجّع» brings the rules back, never the girls' flow.
      const back = withAgentFlow(target.rule, agentFlowOf(before.rule));
      modeRefused = movesTheMode(back, before) && !can(editor, MODE_KEY);
      if (modeRefused) return null;
      conflicts = findConflicts(back, { agents, offers });
      if (conflicts.length > 0) return null;
      did = 'REVERTED';
      return versionedAfterSave(stored, { rule: back, effectiveAt, byUserId: user.id }, now, CENTER_SETTINGS_TODAY);
    });
    if (modeRefused) return refuse(403, 'MODE_SWITCH_FORBIDDEN', MODE_FORBIDDEN_AR, { field: 'mode' });
    if (conflicts.length > 0) return refuse(409, 'RULE_CONFLICTS', CONFLICTS_AR, { conflicts });
    if (!written) return refuse(409, 'NO_SUCH_VERSION', 'ما في نسخة قبل هاي ترجعلها.');

    const was = before as ReturnType<typeof centerAt> | null;
    const after = centerAt(doc, now);
    await logAudit({
      companyId, userId: user.id, action: 'CONFIRMATION_CENTER_REVERTED', entity: 'Store', entityId: storeId,
      previousData: was, newData: { did, version: version ?? 0, modeFrom: was?.rule.mode ?? null, modeTo: doc?.current.mode ?? null, ...after, effectiveAt: doc?.effectiveAt ?? null },
    });
    return NextResponse.json(await answer({ companyId, storeId, doc, unreadable: false, agents, offers, nowMs: now, nextStart: nextWorkStart(new Date(now), country) }));
  } catch (error) {
    if (error instanceof CenterUnreadable) return refuse(409, 'CENTER_UNREADABLE', UNREADABLE_AR);
    return apiErrorResponse(error);
  }
}
