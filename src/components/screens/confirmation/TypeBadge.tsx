import React from 'react';
import type { TypeBadgeData, TypeKey } from '@/lib/type-badge';

/**
 * THE TYPE OF A CARD ON «طلباتي» (the owner, 2/12): its name in words and one fixed colour per type, from the system's own colours (both themes). Which type it is, and
 * what it says beside the name, is the server's answer (`type-badge.ts`): nothing is guessed here.
 */
const TONE: Record<TypeKey, string> = {
  // «جديد» is neutral (`STATE_TONE`): the action colour never carries a state.
  NEW: 'bg-[var(--sys-surface)] text-[var(--sys-heading)] border-[var(--sys-border-strong)]',
  POSTPONED: 'bg-[var(--sys-chart-3)]/20 text-[var(--sys-heading)] border-[var(--sys-chart-3)]',
  NO_ANSWER: 'bg-[var(--sys-warning-soft)] text-[var(--sys-warning)] border-[var(--sys-warning)]/30',
  FOLLOW_UP: 'bg-[var(--sys-success-soft)] text-[var(--sys-success)] border-[var(--sys-success)]/30',
  WINBACK: 'bg-[var(--sys-destructive-soft)] text-[var(--sys-destructive)] border-[var(--sys-destructive-border)]',
};

export function TypeBadge({ badge }: { badge?: TypeBadgeData | null }) {
  if (!badge) return null;
  return (
    <span data-type-badge={badge.key} className={`rounded-md border px-2 py-0.5 text-note font-semibold ${TONE[badge.key]}`}>
      {badge.label}
      {badge.detail && <span className="tabular-nums"> · {badge.detail}</span>}
    </span>
  );
}
