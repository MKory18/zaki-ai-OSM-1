// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import React from 'react';

/** On a phone the list/board switch sits on the header line (one copy), not in a row of its own under the strip — so the first order fits the first screen. */
const { phone } = vi.hoisted(() => ({ phone: { on: true } }));
vi.mock('@/hooks/useIsPhone', () => ({ useIsPhone: () => phone.on }));
vi.mock('@/context/AppContext', () => ({ useApp: () => ({ currentUser: { id: 'u' } }) }));
vi.mock('@/lib/can', () => ({ userCan: () => false }));
vi.mock('@/lib/api-client', () => ({ apiJson: vi.fn(async () => ({ agents: [] })) }));
vi.mock('@/components/confirmation/distribution/mode/useDistributionMode', () => ({ useDistributionMode: () => ({ state: { mode: 'RULES', manualSubMode: 'SUPERVISOR_ASSIGNS' } }) }));
vi.mock('@/components/confirmation/distribution/mode/ModeBar', () => ({ ModeBar: () => <i data-testid="mode-bar" /> }));
vi.mock('@/components/confirmation/distribution/strip/AgentsStrip', () => ({ AgentsStrip: () => <i data-testid="strip" /> }));
vi.mock('@/components/confirmation/distribution/list/DistributionOrdersList', () => ({ DistributionOrdersList: () => <i data-testid="list" /> }));
vi.mock('@/components/confirmation/distribution/journey/OrderJourney', () => ({ OrderJourney: () => null }));
vi.mock('@/components/confirmation/distribution/board/DistributionBoard', () => ({ DistributionBoard: () => <i data-testid="board" /> }));
vi.mock('@/components/confirmation/distribution/manual/SupervisorAssign', () => ({ SupervisorAssign: () => null }));
vi.mock('@/components/confirmation/ai/AiDistributionPanel', () => ({ AiDistributionPanel: () => null }));

import { ConfirmationDistributionScreen } from './ConfirmationDistributionScreen';

afterEach(cleanup);

describe('«التوزيع» first screen on a phone', () => {
  it('draws the switch once, inside the page header, and it still works', async () => {
    render(<ConfirmationDistributionScreen />);
    const groups = screen.getAllByRole('group', { name: 'طريقة العرض' });
    expect(groups).toHaveLength(1);
    expect(groups[0].closest('header')).not.toBeNull();
    screen.getByText('لوحة').click();
    expect(await screen.findByTestId('board')).toBeTruthy();
  });
  it('on the desk the switch is its own row under the strip, outside the header', () => {
    phone.on = false;
    render(<ConfirmationDistributionScreen />);
    const group = screen.getByRole('group', { name: 'طريقة العرض' });
    expect(group.closest('header')).toBeNull();
    expect(group.className).toContain('flex');
    phone.on = true;
  });
});
