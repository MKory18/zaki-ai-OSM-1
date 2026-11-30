// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import React from 'react';

/** «البنات بيختاروا»: the queue list stands where the pull button was, the button is gone, the caps stay; «المشرف بيوزّع» keeps its notice and gets no list. */
const { picked } = vi.hoisted(() => ({ picked: { cb: null as null | ((id: string) => void) } }));
vi.mock('@/components/confirmation/distribution/manual/AgentPick', () => ({
  AgentPick: (p: { onPicked?: (id: string) => void }) => {
    picked.cb = p.onPicked ?? null;
    return <div data-testid="agent-pick">list</div>;
  },
}));
import { PullBar, SUPERVISOR_ASSIGNS_AR } from './PullBar';

afterEach(() => { cleanup(); picked.cb = null; });

const reload = vi.fn();
const queue = {
  pulling: false,
  error: null,
  lastRefusal: { current: null },
  pull: vi.fn(),
  reload,
  data: { canPull: true, waiting: 3, owned: { total: 1, withoutAttempt: 0, heldForHer: 0 }, caps: { total: 8, withoutAttempt: 3 }, refusal: null },
} as never;
const bar = (sub: 'AGENTS_PICK' | 'SUPERVISOR_ASSIGNS', onPulled = () => {}) => (
  <PullBar
    queue={queue}
    canPull
    myDay={{ mode: 'MANUAL', manualSubMode: sub } as never}
    handCount={1}
    onPulled={onPulled}
    onShowOrder={() => {}}
    onWorkFirst={() => {}}
  />
);

describe('PullBar in MANUAL', () => {
  it('agents-pick: mounts the list, hides the pull button, keeps the caps', () => {
    const { container } = render(bar('AGENTS_PICK'));
    expect(screen.getByTestId('agent-pick')).toBeTruthy();
    expect(container.querySelector('button')).toBeNull();
    expect(container.querySelector('[data-caps]')).not.toBeNull();
  });
  it('a pick reloads the queue and the desk', async () => {
    const onPulled = vi.fn();
    render(bar('AGENTS_PICK', onPulled));
    await picked.cb!('o1');
    expect(reload).toHaveBeenCalled();
    expect(onPulled).toHaveBeenCalled();
  });
  it('supervisor-assigns: the notice, no list, no button', () => {
    const { container } = render(bar('SUPERVISOR_ASSIGNS'));
    expect(screen.getByText(new RegExp(SUPERVISOR_ASSIGNS_AR.slice(0, 20)))).toBeTruthy();
    expect(screen.queryByTestId('agent-pick')).toBeNull();
    expect(container.querySelector('button')).toBeNull();
  });
});
