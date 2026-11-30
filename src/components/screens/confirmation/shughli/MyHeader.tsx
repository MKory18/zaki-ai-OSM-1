'use client';

import React from 'react';
import { Card } from '@/components/ui/Card';
import { arTime } from '@/lib/format';
import type { HerHour, MyDay } from '@/lib/shughli/my-day-words';

/** HER HEADER (one short card — on a phone it sits above the order, so an hour that says «ما في» is left out): whether she is on shift now, her no-answer hour, her win-back hour, her work hours — each as the server said it. */

export function statusWords(attendance: MyDay['attendance']): string {
  if (attendance.state === 'IN') return `على الدوام من ${arTime(attendance.since)}`;
  if (attendance.state === 'OUT') return `أنهيتي دوامك ${arTime(attendance.since)}`;
  return 'لسا ما سجّلتي بداية دوامك';
}

export function hourWords(hour: HerHour): string {
  if (hour.kind === 'OWN') return `${hour.from} – ${hour.to}`;
  if (hour.kind === 'BY_TURN') return 'حسب الدور';
  if (hour.kind === 'NOT_TAKING') return 'ما بتاخدي استرجاع';
  return 'ما في';
}

export function MyHeader({ myDay, caps }: { myDay: MyDay | null; /** The pull caps, shown here while a call is owed (the fixed bar is then the button alone). */ caps?: React.ReactNode }) {
  if (!myDay) return null;
  const facts: { label: string; value: string }[] = [
    ...(myDay.noAnswerHour && myDay.noAnswerHour.kind !== 'NONE' ? [{ label: 'ساعة «لا رد»', value: hourWords(myDay.noAnswerHour) }] : []),
    ...(myDay.winbackHour && myDay.winbackHour.kind !== 'NONE' ? [{ label: 'ساعة الاسترجاع', value: hourWords(myDay.winbackHour) }] : []),
    ...(myDay.workHours ? [{ label: 'دوامك', value: myDay.workHours.restToday ? 'اليوم يوم راحتك' : `${myDay.workHours.from} – ${myDay.workHours.to}` }] : []),
  ];
  return (
    <section aria-label="حالتي">
      <Card padding="sm" className="space-y-0.5">
        <p className="text-sm font-semibold leading-tight text-[var(--sys-heading)] tabular-nums">{statusWords(myDay.attendance)}</p>
        {facts.length > 0 && (
          <ul className="flex flex-wrap gap-x-2 gap-y-0.5 text-note leading-tight text-[var(--sys-muted-foreground)]">
            {facts.map((f) => (
              <li key={f.label}>
                {f.label}: <span className="tabular-nums">{f.value}</span>
              </li>
            ))}
          </ul>
        )}
        {caps}
      </Card>
    </section>
  );
}
