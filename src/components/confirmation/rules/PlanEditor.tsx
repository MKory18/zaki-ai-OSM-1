'use client';

import React from 'react';
import { Button } from '@/components/ui/Button';
import type { CenterConflict } from '@/lib/confirmation-center/conflicts';
import type { CenterSettings, NoAnswerPlan } from '@/lib/confirmation-center/settings-model';
import { PlanBuilder } from './plan/PlanBuilder';
import type { CenterView } from './types';
import { AS_TODAY, planSummary } from './words';

export const FIRST_ATTEMPT = 'المحاولة 1: وقت السحب، عند اللي سحبته.';
export const PLAN_STARTS_FROM_TODAY = 'بتبلّش من جدول اليوم مكتوب كخطة. «مش قبل كذا ساعة» و«على كم يوم» ما إلهن خانة بالخطة، فراجع الأيام والساعات قبل ما تحفظ.';

export function PlanEditor({ settings, view, conflicts = [], onChange, canEdit }: { settings: CenterSettings; view: Pick<CenterView, 'ranges' | 'todayPlan'>; conflicts?: readonly CenterConflict[]; onChange: (plan: NoAnswerPlan | null) => void; canEdit: boolean }) {
  const plan = settings.noAnswerPlan;
  const R = view.ranges;

  if (!plan) {
    return (
      <div className="space-y-2" data-plan>
        <p className="text-sm text-[var(--sys-foreground)]">{planSummary(settings)}</p>
        <p className="text-note text-[var(--sys-muted-foreground)]">{FIRST_ATTEMPT}</p>
        {canEdit && (
          <>
            <Button variant="secondary" size="lg" onClick={() => onChange(structuredClone(view.todayPlan))}>
              ابنيها إنت (من جدول اليوم)
            </Button>
            <p className="text-note text-[var(--sys-muted-foreground)]">{PLAN_STARTS_FROM_TODAY}</p>
          </>
        )}
      </div>
    );
  }

  return (
    <div className="min-w-0 space-y-3" data-plan>
      <PlanBuilder value={plan} ranges={R} conflicts={conflicts} canEdit={canEdit} onChange={onChange} />
      {canEdit && (
        <Button variant="secondary" size="lg" onClick={() => onChange(null)}>
          {`رجّعها ${AS_TODAY}`}
        </Button>
      )}
    </div>
  );
}
