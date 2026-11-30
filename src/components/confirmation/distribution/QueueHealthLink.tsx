'use client';

import React, { useCallback, useState } from 'react';
import Link from 'next/link';
import { Badge } from '@/components/ui/Badge';
import { apiJson } from '@/lib/api-client';
import { useLiveRefresh } from '@/hooks/useLiveRefresh';
import type { HealthAlert } from '@/lib/queue-health-words';

/**
 * «صحة الطابور» on «التوزيع» (the reference's card between the strip and the list): ONE line — the name, the alert chip when the queue raised
 * any, and a link to `/confirmation/queue`, where the full board lives. It reads the board's own door (`GET /api/confirmation/health`, which
 * asks `confirmation.supervise` and is read-only); there is no second reader and nothing is worked out here — the alerts are the server's.
 * Like the board, it draws NOTHING while the owner's «أولوية الطابور» switch is off, or on a refusal, a failure or an odd answer.
 */
interface Answer { enabled: boolean; alerts?: HealthAlert[] }

const valid = (x: unknown): x is Answer => !!x && typeof x === 'object' && typeof (x as Answer).enabled === 'boolean';

export function QueueHealthLink() {
  const [data, setData] = useState<Answer | null>(null);

  const load = useCallback(async () => {
    try {
      const a = await apiJson<unknown>('/api/confirmation/health');
      setData(valid(a) && a.enabled ? a : null);
    } catch {
      setData(null);
    }
  }, []);

  useLiveRefresh(load, { everyMs: 120_000 });

  if (!data) return null;
  const n = data.alerts?.length ?? 0;
  return (
    <Link
      href="/confirmation/queue"
      className="flex min-h-10 sm:min-h-11 items-center justify-between gap-2 rounded-md border border-[var(--sys-border)] px-3"
      aria-label={n > 0 ? `صحة الطابور — ${n === 1 ? 'تنبيه واحد' : `${n} تنبيهات`}` : 'صحة الطابور'}
    >
      <span className="font-semibold">صحة الطابور</span>
      <span className="flex items-center gap-2">
        {n > 0 && <Badge variant="warning">{n === 1 ? 'تنبيه' : `${n} تنبيهات`}</Badge>}
        <span className="text-note text-[var(--sys-muted-foreground)]">افتح ←</span>
      </span>
    </Link>
  );
}
