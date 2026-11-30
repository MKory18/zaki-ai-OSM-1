import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SessionUser } from '@/types/auth';

/**
 * WHO GETS «شغلي». No agent leaves «طلباتي»; the overseer who pulls gets the new screen as soon as it is deployed; and nothing that goes wrong ever takes the
 * old screen away.
 */

const { full } = vi.hoisted(() => ({ full: { value: false } }));

vi.mock('../authorization', () => ({
  can: (user: { permissions: string[] }, permission: string) => user.permissions.includes(permission),
  hasFullAccess: () => full.value,
}));

import { deskLayoutFor } from './screen-layout';

const who = (...permissions: string[]) => ({ id: 'u1', permissions }) as unknown as SessionUser;
const AGENT = ['confirmation.work', 'confirmation.pull', 'orders.contact_log'];

beforeEach(() => {
  full.value = false;
});

describe('agents keep «طلباتي»', () => {
  it('an agent who pulls', () => {
    expect(deskLayoutFor(who(...AGENT))).toBe('classic');
  });

  it('an agent without the pull key', () => {
    expect(deskLayoutFor(who('confirmation.work'))).toBe('classic');
  });

  it('an agent whose role holds `confirmation.supervise` — that key does not make her an overseer', () => {
    expect(deskLayoutFor(who(...AGENT, 'confirmation.supervise'))).toBe('classic');
  });
});

describe('whoever oversees the desk', () => {
  it.each(['confirmation.reassign', 'team.monitor'])('who pulls and holds %s gets «شغلي»', (key) => {
    expect(deskLayoutFor(who(...AGENT, key))).toBe('shughli');
  });

  it('the owner (full access) too', () => {
    full.value = true;
    expect(deskLayoutFor(who('confirmation.pull'))).toBe('shughli');
  });

  it('who does not pull keeps the screen she reads colleagues on', () => {
    expect(deskLayoutFor(who('confirmation.work', 'team.monitor'))).toBe('classic');
  });
});

describe('it fails to the old screen', () => {
  it('a session that cannot be read', () => {
    expect(deskLayoutFor(null as unknown as SessionUser)).toBe('classic');
  });
});
