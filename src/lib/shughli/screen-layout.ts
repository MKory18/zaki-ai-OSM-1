import { can, hasFullAccess } from '../authorization';
import type { SessionUser } from '@/types/auth';

/**
 * WHICH DESK `/confirmation/mine` DRAWS: «شغلي» (the confirmation centre's stage 3) or «طلباتي» as it was.
 *
 *   · whoever oversees the desk (full access, or `confirmation.reassign` / `team.monitor` — keys no confirmation agent holds) AND pulls (`confirmation.pull`) gets
 *     «شغلي» as soon as it is deployed;
 *   · an overseer who does not pull keeps «طلباتي»: her use of the page is reading a colleague's desk;
 *   · everybody else — the agents, with the pull key or without it — keeps «طلباتي». The store's switch for the agents' new flow (OFF by default) is read here
 *     once it exists; until then it is as if it were off, everywhere.
 *
 * `confirmation.supervise` is NOT asked: an agent's role has held it before (`mustHoldToWork`), and it would open the new desk to her with the switch off.
 * Anything that goes wrong is «طلباتي»: the old desk is never lost to this question. It opens no door — every press on either desk is judged by its own route.
 */
export type DeskLayout = 'classic' | 'shughli';

export function deskLayoutFor(user: SessionUser): DeskLayout {
  try {
    const oversees = hasFullAccess(user) || can(user, 'confirmation.reassign') || can(user, 'team.monitor');
    return oversees && can(user, 'confirmation.pull') ? 'shughli' : 'classic';
  } catch {
    return 'classic';
  }
}
