'use client';

import React, { useState } from 'react';
import { apiJson } from '@/lib/api-client';
import { Button } from '@/components/ui/Button';
import { useIsPhone } from '@/hooks/useIsPhone';
import { useConfirm } from '@/components/ui/Confirm';
import {
  MECHANISM, MODE_CHANGED_EVENT, MODE_NAME, MODE_URL, SUB_NAME, modeLine, sinceWords, useDistributionMode,
  type DistributionMode, type ManualSubMode, type ModeState,
} from './useDistributionMode';

/**
 * THE MODE BAR OF «التوزيع» (section 2.5 A1, 2.11): the active mode, since when, its mechanism in one line, three equal full-width buttons (MANUAL ·
 * RULES · AI) and, under MANUAL, the sub-mode switch. Exactly one mode is active; a switch is a confirm step and then one `PUT` to
 * `/api/confirmation/distribution/mode`, which enforces the key, the validator and the audit — the buttons being disabled for a viewer without the key
 * is courtesy, not the guard. The saved rules are kept by the server when the mode changes, and the confirm says so.
 *
 * AI is shown with the validator's own sentence while the server refuses it, and is not offered; this file has no opinion about when it opens.
 */
const MODES: DistributionMode[] = ['MANUAL', 'RULES', 'AI'];
const SUBS: ManualSubMode[] = ['SUPERVISOR_ASSIGNS', 'AGENTS_PICK'];

/** The mode sentence in one phone line (the desk keeps the full one). */
const MECHANISM_PHONE: Record<DistributionMode, string> = {
  MANUAL: 'التوزيع بإيد الناس، وحد اليد شغّال.',
  RULES: 'البنت بتكبس «اسحبي التالي» والسيرفر بيقرر.',
  AI: 'الذكاء بيختار جوّا نفس القواعد وبيكتب السبب.',
};

export function ModeBar() {
  const confirm = useConfirm();
  const phone = useIsPhone();
  const { state, error, setState } = useDistributionMode();
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<string | null>(null);

  if (error && !state) return <p className="text-note text-[var(--sys-destructive)]" role="alert">{error}</p>;
  if (!state) return <p className="text-note text-[var(--sys-muted-foreground)]">عم يحمّل وضع التوزيع…</p>;

  const reasons = state.aiRefusedAr !== null || !state.canSwitch;
  const lock = !state.canSwitch || state.unreadable || state.pendingRules || busy;

  const switchTo = async (mode: DistributionMode, sub: ManualSubMode) => {
    const next = modeLine({ mode, manualSubMode: sub });
    const ok = await confirm({
      title: `بدّل وضع التوزيع لـ «${next}»؟`,
      body: 'بيسري هلّق على كل المتجر، والقواعد المحفوظة بتضل متل ما هي. التبديل بينكتب بسجل التدقيق.',
      confirmLabel: 'أكّد التبديل',
    });
    if (!ok) return;
    setBusy(true);
    setSaid(null);
    try {
      const r = await apiJson<{ mode: ModeState }>(MODE_URL, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode, manualSubMode: mode === 'MANUAL' ? sub : undefined, confirm: true }),
      });
      setState(r.mode);
      window.dispatchEvent(new Event(MODE_CHANGED_EVENT));
      setSaid(`صار الوضع «${modeLine(r.mode)}»`);
    } catch (e) {
      setSaid(e instanceof Error ? e.message : 'ما انبدّل الوضع');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className={phone ? 'space-y-1' : 'space-y-3'} dir="rtl" aria-label="وضع التوزيع">
      <div>
        {/* On a phone the badge under the page name already says «شغّال هلّق: …» and since when — said once, so the first order fits the first screen. */}
        {!phone && <p className="font-semibold">شغّال هلّق: {modeLine(state)}</p>}
        {!phone && <p className="text-note text-[var(--sys-muted-foreground)]">{sinceWords(state.since)}</p>}
        {phone && reasons ? (
          // One line on a phone: the mode sentence with «ليش؟», the refusal sentences behind the tap. Stacked, they pushed the first order out of the first screen (spec 2.11, gate 10).
          <details className="text-note" data-testid="why-refused">
            <summary className="cursor-pointer">{MECHANISM_PHONE[state.mode]} <span className="text-[var(--sys-muted-foreground)]">· ليش؟</span></summary>
            {state.aiRefusedAr && <p className="text-[var(--sys-muted-foreground)]" data-testid="ai-refused">{state.aiRefusedAr}</p>}
            {!state.canSwitch && <p className="text-[var(--sys-muted-foreground)]">تبديل الوضع بدو صلاحية «تبديل وضع التوزيع».</p>}
          </details>
        ) : (
          <p className="text-note">{phone ? MECHANISM_PHONE[state.mode] : MECHANISM[state.mode]}</p>
        )}
      </div>

      <div className="grid w-full grid-cols-3 gap-2" role="group" aria-label="اختار الوضع">
        {MODES.map((m) => {
          const refused = m === 'AI' && state.aiRefusedAr !== null;
          return (
            <Button
              key={m}
              size="lg"
              className="w-full"
              variant={state.mode === m ? 'primary' : 'secondary'}
              aria-pressed={state.mode === m}
              disabled={lock || refused || state.mode === m}
              onClick={() => void switchTo(m, state.manualSubMode)}
            >
              {MODE_NAME[m]}
            </Button>
          );
        })}
      </div>

      {!phone && state.aiRefusedAr && <p className="text-note text-[var(--sys-muted-foreground)]" data-testid="ai-refused">{state.aiRefusedAr}</p>}
      {!phone && !state.canSwitch && <p className="text-note text-[var(--sys-muted-foreground)]">تبديل الوضع بدو صلاحية «تبديل وضع التوزيع» من «الصلاحيات».</p>}
      {state.pendingRules && <p className="text-note text-[var(--sys-muted-foreground)]">في تعديل على القواعد مستني وقته — بدّل الوضع بعد ما يبدأ أو يتلغى.</p>}
      {state.unreadable && <p className="text-note text-[var(--sys-destructive)]">إعدادات هالمتجر مش مفهومة لهالنسخة، فما بنبدّل. راجع المبرمج.</p>}

      {state.mode === 'MANUAL' && (
        <div className="grid w-full grid-cols-2 gap-2" role="group" aria-label="طريقة اليدوي">
          {SUBS.map((s) => (
            <Button
              key={s}
              size="lg"
              className="w-full"
              variant={state.manualSubMode === s ? 'primary' : 'secondary'}
              aria-pressed={state.manualSubMode === s}
              disabled={lock || state.manualSubMode === s}
              onClick={() => void switchTo('MANUAL', s)}
            >
              {SUB_NAME[s]}
            </Button>
          ))}
        </div>
      )}

      {said && <p className="text-note" role="status">{said}</p>}
    </section>
  );
}
