import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { api } from '../api';
import { ALL_CARDS, getCardDefinition } from '../components/dashboards/cardRegistry';
import { CardSettingsDialog } from '../components/dashboards/CardSettingsDialog';
import { EventLogView } from '../components/eventLog/EventLogView';
import { resetEventStoreForTests } from '../eventMarks/store';
import { I18nProvider } from '../i18n/I18nProvider';
import type { EventCategory, EventMark } from '../types';
import { eventMarksChanged } from '../utils/eventMarkEvents';

const T0 = 1_760_000_000;
let events: EventMark[];

beforeEach(() => {
  localStorage.clear();
  resetEventStoreForTests();
  events = [];
  vi.spyOn(api, 'getEventMarks').mockImplementation(async () => ({
    items: [...events],
    total: events.length,
  }));
  vi.spyOn(api, 'getEventCategories').mockResolvedValue([
    { id: 1, builtin: 'outage', colour: 'red', shape: 'cross', event_count: 1 } as EventCategory,
  ]);
});

const wrap = (ui: React.ReactNode) => render(<I18nProvider>{ui}</I18nProvider>);
const mark = (id: number, title: string) =>
  ({
    id,
    category_id: 1,
    title,
    starts_at: T0,
    ends_at: null,
    subject_type: 'install',
  }) as EventMark;

describe('the card option for event marks', () => {
  it('is offered by the cards with a graph over time', () => {
    expect(ALL_CARDS.filter((def) => def.marks).map((def) => def.type)).toEqual([
      'mynode.bytes_chart',
      'mynode.packets_chart',
      'mynode.packet_types_chart',
      'mynode.snr_chart',
      'mynode.rssi_chart',
      'mynode.noise_floor_chart',
      'mynode.airtime_chart',
      'mynode.rx_errors_chart',
      'mynode.battery_chart',
      'app.mesh_packet_types',
      'app.mesh_requests',
      'app.mesh_filter_trend',
      'entity.graph',
    ]);
  });

  const apply = (config: Record<string, unknown>, choice: string) => {
    const onApply = vi.fn();
    wrap(
      <CardSettingsDialog
        def={getCardDefinition('app.mesh_requests')!}
        config={config}
        onApply={onApply}
        onClose={() => {}}
      />
    );
    fireEvent.change(screen.getByLabelText('Event marks on this card'), {
      target: { value: choice },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }));
    return onApply.mock.calls[0][0] as Record<string, unknown>;
  };

  it('is stored with the card', () => {
    expect(apply({}, 'show').marks).toBe('show');
  });

  it('leaves the card as it was when it follows the graph', () => {
    expect(apply({ marks: 'hide' }, '')).not.toHaveProperty('marks');
  });
});

describe('the Recent events card', () => {
  it('lists the latest events and follows changes', async () => {
    events = [mark(1, 'Power cut')];
    const def = getCardDefinition('app.recent_events')!;
    wrap(
      <def.Render
        card={{ id: 'a', type: def.type, x: 0, y: 0, w: 4, h: 5, config: def.defaultConfig() }}
        timeRange={{ preset: '24h' } as never}
        editing={false}
      />
    );
    expect(await screen.findByText('Power cut')).toBeInTheDocument();
    expect(api.getEventMarks).toHaveBeenCalledWith(
      expect.objectContaining({ includeHidden: false, limit: 5 }),
      expect.anything()
    );
    events = [mark(2, 'New antenna'), ...events];
    act(() => eventMarksChanged());
    expect(await screen.findByText('New antenna')).toBeInTheDocument();
  });
});

describe('export and import on the Event log page', () => {
  const page = () => wrap(<EventLogView tab="event-log" onTabChange={() => {}} />);
  const file = (name: string, content: string) => new File([content], name);

  it('links both exports, also before the first event', async () => {
    page();
    expect(await screen.findByRole('link', { name: 'Export JSON' })).toHaveAttribute(
      'href',
      expect.stringMatching(/\/event-marks\/export\?.*format=json/)
    );
    expect(screen.getByRole('link', { name: 'Export CSV' })).toHaveAttribute(
      'href',
      expect.stringContaining('format=csv')
    );
  });

  it('sends the chosen file and lists the rows that were refused', async () => {
    const send = vi.spyOn(api, 'importEvents').mockResolvedValue({
      added: 2,
      skipped: 1,
      categories_added: 0,
      moved_to_note: 0,
      moved_categories: [],
      errors_total: 1,
      errors: ['row 3: title: <b>empty</b>'],
      zone_unused: 0,
    });
    page();
    fireEvent.change(await screen.findByTestId('event-import-file'), {
      target: { files: [file('mine.CSV', 'category,title,starts_at\n')] },
    });
    await waitFor(() =>
      expect(send).toHaveBeenCalledWith('csv', 'category,title,starts_at\n', 'UTC')
    );
    const report = await screen.findByTestId('event-import-errors');
    expect(within(report).getByRole('listitem')).toHaveTextContent('row 3: title: <b>empty</b>');
    expect(report.querySelector('b')).toBeNull();
  });
});
