'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Card, CardContent, CardHeader } from '@/components/ui/Card';
import { apiJson } from '@/lib/api-client';
import { useToast } from '@/components/ui/Toast';
import { useCan } from '@/hooks/useCan';

/**
 * «المحرر الجديد (تجريبي)» — THE OWNER'S SWITCH FOR THE NEW RULES EDITOR (`editor.enabled` in the engine's document, RE3a).
 *
 * Off, nothing changes: this page stays as it is. On, THIS address opens the new editor's frame instead — the same rules, the same cards, the same save, the same permissions — and
 * a link «الصفحة القديمة» brings this page back whenever it is wanted. The sentence says what it changes, because the name of the switch does not: it moves no rule, no
 * number and no order. Its own key: it is NOT «الشاشة الجديدة للبنات» and not the new engine's switch.
 * Seen by whoever opens the page; turned by whoever holds `confirmation.mode_switch` — the server asks it again (and `rules_view`).
 */
const DOOR = '/api/settings/confirmation-center/rules-engine/switch';
interface SwitchAnswer {
  rulesEngineSwitch: { editor: boolean };
}

export function RulesEditorSwitchCard() {
  const toast = useToast();
  const canManage = useCan('confirmation.mode_switch');
  const [state, setState] = useState<SwitchAnswer | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setState(await apiJson<SwitchAnswer>(DOOR));
    } catch {
      setState(null);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  if (!state) return null;

  const flip = async (editor: boolean) => {
    setBusy(true);
    try {
      setState(await apiJson<SwitchAnswer>(DOOR, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ editor }) }));
    } catch (e) {
      toast.failed(e instanceof Error ? e.message : 'تعذر الحفظ');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card>
      <CardHeader
        title="المحرر الجديد (تجريبي)"
        subtitle={
          <>
            بيغيّر شكل هالصفحة بس: نفس القواعد ونفس الكروت ونفس زر الحفظ ونفس الصلاحيات، بإطار جديد. ما بيغيّر قاعدة ولا رقم ولا طلب.
            <br />
            لما تشغّله هالعنوان بيفتح المحرر الجديد، وفيه رابط «الصفحة القديمة» بيرجّعك لهالشكل بأي وقت. مطفي = الصفحة زي ما هي.
          </>
        }
      />
      <CardContent className="space-y-4">
        <label className="flex items-center gap-1 text-xs text-[var(--sys-muted-foreground)]">
          <input type="checkbox" checked={state.rulesEngineSwitch.editor} disabled={!canManage || busy} onChange={(e) => void flip(e.target.checked)} className="h-5 w-5 accent-[var(--sys-primary)]" />
          مفعّل
        </label>
        {!canManage && <p className="text-xs text-[var(--sys-muted)]">بيشغّله بس صاحب صلاحية «تبديل وضع التوزيع، وتشغيل أو إطفاء شاشة البنات الجديدة».</p>}
      </CardContent>
    </Card>
  );
}
