import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DashboardSummary } from '../types';

const mocks = vi.hoisted(() => ({
  api: {
    listDashboards: vi.fn(),
    createDashboard: vi.fn(),
    orderDashboards: vi.fn(),
  },
}));

vi.mock('../api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../api')>();
  return { ...actual, api: mocks.api };
});

vi.mock('../components/ui/sonner', () => ({
  toast: { error: vi.fn(), success: vi.fn() },
}));

import { DashboardsListView } from '../components/dashboards/DashboardsListView';
import { encodeTextCode } from '../lib/dashboards/shareFormat';

beforeAll(async () => {
  if (typeof globalThis.CompressionStream === 'undefined') {
    const web = await import('node:stream/web');
    Object.assign(globalThis, {
      CompressionStream: web.CompressionStream,
      DecompressionStream: web.DecompressionStream,
    });
  }
});

const LIST: DashboardSummary[] = [
  { id: 'my-node', name: 'My Node', position: 0, builtin: 'my_node', updated_at: 1 },
  { id: 'a', name: 'Shack', position: 1, builtin: null, updated_at: 1765000000 },
  { id: 'b', name: 'Repeaters', position: 2, builtin: null, updated_at: 1765000000 },
];

function created(id: string, name: string) {
  return { id, name, position: 3, builtin: null, updated_at: 2, doc: null };
}

async function renderList() {
  const onOpen = vi.fn();
  render(<DashboardsListView onOpen={onOpen} />);
  await screen.findByRole('button', { name: /^Shack/ });
  return { onOpen };
}

beforeEach(() => {
  for (const fn of Object.values(mocks.api)) fn.mockReset();
  mocks.api.listDashboards.mockResolvedValue(LIST);
});

describe('DashboardsListView', () => {
  it('lists the built-in dashboard and the user dashboards', async () => {
    await renderList();
    expect(screen.getByRole('button', { name: /^Repeaters/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^My Node/ })).toBeInTheDocument();
  });

  it('opens a dashboard from the list', async () => {
    const { onOpen } = await renderList();
    fireEvent.click(screen.getByRole('button', { name: /^Shack/ }));
    expect(onOpen).toHaveBeenCalledWith('a', 'Shack');
  });

  it('New asks for a name in a dialog, creates the dashboard and opens it', async () => {
    mocks.api.createDashboard.mockResolvedValue(created('n1', 'Garden'));
    const { onOpen } = await renderList();
    fireEvent.click(screen.getByRole('button', { name: 'New dashboard' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Name of the new dashboard'), {
      target: { value: '  Garden  ' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create' }));
    await waitFor(() => expect(onOpen).toHaveBeenCalledWith('n1', 'Garden'));
    expect(mocks.api.createDashboard).toHaveBeenCalledWith('Garden');
  });

  it('New does nothing when the name dialog is cancelled', async () => {
    await renderList();
    fireEvent.click(screen.getByRole('button', { name: 'New dashboard' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(mocks.api.createDashboard).not.toHaveBeenCalled();
  });

  it('imports a valid code with its decoded name', async () => {
    const code = await encodeTextCode({
      format: 'rtfm-ev-dashboard',
      version: 1,
      name: 'Shared one',
      time_range: { window: '1h', start: null, end: null },
      cards: [{ id: 'c1', type: 'core.note', x: 0, y: 0, w: 4, h: 3, config: { text: 'x' } }],
    });
    mocks.api.createDashboard.mockResolvedValue(created('i1', 'Shared one'));
    const { onOpen } = await renderList();
    fireEvent.click(screen.getByRole('button', { name: 'Import' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('tab', { name: 'Code' }));
    fireEvent.change(within(dialog).getByRole('textbox'), { target: { value: code } });
    expect(await within(dialog).findByText(/Shared one/)).toBeInTheDocument();
    expect(within(dialog).getByText(/1 card/)).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Import dashboard' }));
    await waitFor(() => expect(onOpen).toHaveBeenCalledWith('i1', 'Shared one'));
    const [name, doc] = mocks.api.createDashboard.mock.calls[0];
    expect(name).toBe('Shared one');
    expect(doc.cards).toHaveLength(1);
    expect(doc).not.toHaveProperty('name');
  });

  it('shows the invalid-code error and creates nothing for a bad code', async () => {
    await renderList();
    fireEvent.click(screen.getByRole('button', { name: 'Import' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('tab', { name: 'Code' }));
    fireEvent.change(within(dialog).getByRole('textbox'), {
      target: { value: 'RTFMDASH1:%%%' },
    });
    expect(
      await within(dialog).findByText('This is not a valid dashboard file or code.')
    ).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Import dashboard' })).toBeDisabled();
    expect(mocks.api.createDashboard).not.toHaveBeenCalled();
  });

  it('shows the newer-version error for plain JSON from a newer install', async () => {
    await renderList();
    fireEvent.click(screen.getByRole('button', { name: 'Import' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('tab', { name: 'Code' }));
    fireEvent.change(within(dialog).getByRole('textbox'), {
      target: {
        value: JSON.stringify({ format: 'rtfm-ev-dashboard', version: 2, name: 'X', cards: [] }),
      },
    });
    expect(
      await within(dialog).findByText(/made by a newer version of RTFM-EV/)
    ).toBeInTheDocument();
  });

  it('reorders with the full id list, keeping the built-in one in place', async () => {
    mocks.api.orderDashboards.mockResolvedValue([LIST[0], LIST[2], LIST[1]]);
    await renderList();
    fireEvent.click(screen.getByRole('button', { name: 'Change order' }));
    fireEvent.click(screen.getAllByRole('button', { name: 'Move down' })[0]);
    await waitFor(() =>
      expect(mocks.api.orderDashboards).toHaveBeenCalledWith(['my-node', 'b', 'a'])
    );
  });
});
