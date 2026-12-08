import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { BatteryHistoryStats, DashboardCard } from '../types';

const mocks = vi.hoisted(() => ({
  api: { getBatteryHistory: vi.fn() },
}));

vi.mock('../api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../api')>();
  return { ...actual, api: mocks.api };
});

import {
  ALL_CARDS,
  cardsByFamily,
  exportCardConfig,
  getCardDefinition,
} from '../components/dashboards/cardRegistry';

const timeRange = { window: '1h', start: null, end: null };

function renderCard(type: string, config: Record<string, unknown>) {
  const def = getCardDefinition(type)!;
  const card: DashboardCard = { id: 'c1', type, x: 0, y: 0, w: 4, h: 3, config };
  const Render = def.Render;
  return render(<Render card={card} timeRange={timeRange} editing={false} />);
}

function battery(mv: number | null): BatteryHistoryStats {
  return {
    sample_interval_seconds: 60,
    coverage_seconds: 3600,
    latest_battery_mv: mv,
    latest_timestamp: mv === null ? null : Math.floor(Date.now() / 1000) - 120,
    samples: [],
  };
}

beforeEach(() => {
  mocks.api.getBatteryHistory.mockReset();
});

describe('card registry', () => {
  it('has the two core cards; other families are tested in their own files', () => {
    expect(
      ALL_CARDS.filter((c) => c.family === 'core')
        .map((c) => c.type)
        .sort()
    ).toEqual(['core.note', 'core.own_battery']);
    const fams = cardsByFamily();
    expect(fams.core).toHaveLength(2);
    expect(fams.mynode).toEqual([]);
    expect(fams.app).toEqual([]);
    expect(getCardDefinition('x.unknown')).toBeUndefined();
  });

  it('exports an unknown card config unchanged', () => {
    const card: DashboardCard = {
      id: 'c',
      type: 'x.unknown',
      x: 0,
      y: 0,
      w: 1,
      h: 1,
      config: { a: 1 },
    };
    expect(exportCardConfig(card)).toEqual({ a: 1 });
  });
});

describe('core.note', () => {
  it('keeps line breaks and renders markup as literal text', () => {
    const { container } = renderCard('core.note', { text: 'a\nb <b>x</b>' });
    expect(container.querySelector('b')).toBeNull();
    const body = screen.getByTestId('dashboard-note');
    expect(body.textContent).toBe('a\nb <b>x</b>');
    expect(body.className).toContain('whitespace-pre-wrap');
  });

  it('edits its text in the settings textarea, capped at 2000 characters', () => {
    const def = getCardDefinition('core.note')!;
    const Settings = def.Settings!;
    const onChange = vi.fn();
    render(<Settings config={{ text: 'old' }} onChange={onChange} />);
    const box = screen.getByRole('textbox');
    expect(box).toHaveAttribute('maxLength', '2000');
    fireEvent.change(box, { target: { value: 'new' } });
    expect(onChange).toHaveBeenCalledWith({ text: 'new' });
  });
});

describe('core.own_battery', () => {
  it('shows the latest battery voltage with two decimals', async () => {
    mocks.api.getBatteryHistory.mockResolvedValue(battery(4020));
    renderCard('core.own_battery', {});
    expect(await screen.findByText('4.02 V')).toBeInTheDocument();
    expect(mocks.api.getBatteryHistory).toHaveBeenCalledTimes(1);
  });

  it('shows the no-data text when there is no reading', async () => {
    mocks.api.getBatteryHistory.mockResolvedValue(battery(null));
    renderCard('core.own_battery', {});
    expect(await screen.findByText('No data yet')).toBeInTheDocument();
  });
});
