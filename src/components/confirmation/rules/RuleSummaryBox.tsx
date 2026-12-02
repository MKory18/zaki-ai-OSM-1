import React from 'react';
import { Card, CardContent, CardHeader } from '@/components/ui/Card';

/** The one line that says where the two old cards went (request C2). */
export const RULE_REPLACED_LINE = 'القاعدة الوحدة اللي فوق بدّلت «نظام الجولات» و«الطلب يرجع للطابور فوراً» — انشالوا من هون وما بيتغيّروا بعد هلّق.';

/**
 * «القاعدة بالمختصر» — THE BOX THAT SAYS THE RULE IN ONE READING, for the old page and the new editor's frame alike (one box, drawn the same in both). `lines` is its text, written
 * on the server from the constants and the switches the engine reads (`confirmation-rule-summary.ts`); this box decides nothing and types no number.
 */
export function RuleSummaryBox({ lines }: { lines: string[] }) {
  return (
    <Card>
      <CardHeader title="القاعدة بالمختصر" subtitle="هيك بيصير بالطلب اللي ما بيرد، بأرقام الإعدادات الحالية. للقراءة بس." />
      <CardContent>
        <ul className="space-y-1.5 ps-5 text-sm leading-relaxed text-[var(--sys-foreground)]" data-rule-summary>
          {lines.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
        <p className="mt-2 text-note leading-relaxed text-[var(--sys-muted-foreground)]" data-rule-replaced>
          {RULE_REPLACED_LINE}
        </p>
      </CardContent>
    </Card>
  );
}
