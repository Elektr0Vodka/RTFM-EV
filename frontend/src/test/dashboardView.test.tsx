import { Profiler } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Dashboard, DashboardCard } from '../types';

const mocks = vi.hoisted(() => ({
  api: {
    getDashboard: vi.fn(),
    saveDashboard: vi.fn(),
    deleteDashboard: vi.fn(),
    createDashboard: vi.fn(),
    getBatteryHistory: vi.fn(),
    getContacts: vi.fn(),
    getRadioIdentities: vi.fn(),
    getNoiseFloorHistory: vi.fn(),
    getBatteryRange: vi.fn(),
    getAirtimeRange: vi.fn(),
  },
  toastError: vi.fn(),
}));

vi.mock('../api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../api')>();
  return { ...actual, api: mocks.api };
});

vi.mock('../components/ui/sonner', () => ({
  toast: { error: mocks.toastError, success: vi.fn() },
}));

vi.mock('../components/dashboards/cardRegistry', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../components/dashboards/cardRegistry')>();
  const { TEST_CARDS } = await import('./helpers/dashboardTestCards');
  const extra = new Map(TEST_CARDS.map((def) => [def.type, def]));
  return {
    ...actual,
    getCardDefinition: (type: string) => extra.get(type) ?? actual.getCardDefinition(type),
  };
});

import { DashboardView } from '../components/dashboards/DashboardView';
import { confirmMock } from './confirmMock';

vi.mock('../components/ui/confirm-dialog', () => import('./confirmMock'));

const widthDescriptor = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientWidth');
let gridWidth = 1280;

beforeAll(() => {
  // jsdom has no layout; give the grid a desktop width.
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', {
    configurable: true,
    get: () => gridWidth,
  });
});

afterAll(() => {
  if (widthDescriptor) Object.defineProperty(HTMLElement.prototype, 'clientWidth', widthDescriptor);
});

function note(id: string, x: number, y: number, text = id): DashboardCard {
  return { id, type: 'core.note', x, y, w: 4, h: 3, config: { text } };
}

function dashboard(cards: DashboardCard[]): Dashboard {
  return {
    id: 'd1',
    name: 'Shack',
    position: 1,
    builtin: null,
    updated_at: 100,
    doc: {
      format: 'rtfm-ev-dashboard',
      version: 1,
      time_range: { window: '1h', start: null, end: null },
      cards,
    },
  };
}

function savedCards(): DashboardCard[] {
  const calls = mocks.api.saveDashboard.mock.calls;
  const [, , doc] = calls[calls.length - 1];
  return doc.cards;
}

async function renderView(cards: DashboardCard[], onDeleted = vi.fn()) {
  const d = dashboard(cards);
  mocks.api.getDashboard.mockResolvedValue(d);
  mocks.api.saveDashboard.mockImplementation(async (_id, name, doc) => ({ ...d, name, doc }));
  render(<DashboardView dashboardId="d1" onDeleted={onDeleted} />);
  await screen.findByRole('heading', { name: 'Shack' });
  return { onDeleted };
}

beforeEach(() => {
  gridWidth = 1280;
  for (const fn of Object.values(mocks.api)) fn.mockReset();
  mocks.toastError.mockReset();
});

describe('DashboardView', () => {
  it('renders the cards of the loaded doc in view mode with no edit controls', async () => {
    await renderView([note('a', 0, 0, 'hello there')]);
    expect(screen.getByText('hello there')).toBeInTheDocument();
    expect(screen.getByText('Note')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Move Note right/ })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Done' })).toBeNull();
    expect(mocks.api.getDashboard).toHaveBeenCalledWith('d1');
  });

  it('adds a note from the catalog and saves it on Done', async () => {
    await renderView([]);
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    fireEvent.click(screen.getByRole('button', { name: 'Add card' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: /^Note/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(mocks.api.saveDashboard).toHaveBeenCalledTimes(1));
    const [id, name, doc] = mocks.api.saveDashboard.mock.calls[0];
    expect(id).toBe('d1');
    expect(name).toBe('Shack');
    expect(doc.cards).toHaveLength(1);
    expect(doc.cards[0]).toMatchObject({ type: 'core.note', x: 0, y: 0, w: 4, h: 3 });
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Done' })).toBeNull());
  });

  it('moves a card right with the move button', async () => {
    await renderView([note('a', 0, 0)]);
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    fireEvent.click(screen.getByRole('button', { name: 'Move Note right' }));
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(mocks.api.saveDashboard).toHaveBeenCalledTimes(1));
    expect(savedCards()[0]).toMatchObject({ id: 'a', x: 1, y: 0 });
  });

  it('makes a card wider and taller with the resize buttons', async () => {
    await renderView([note('a', 0, 0)]);
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    fireEvent.click(screen.getByRole('button', { name: 'Make Note wider' }));
    fireEvent.click(screen.getByRole('button', { name: 'Make Note taller' }));
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(mocks.api.saveDashboard).toHaveBeenCalledTimes(1));
    expect(savedCards()[0]).toMatchObject({ w: 5, h: 4 });
  });

  it('Cancel discards an added card', async () => {
    await renderView([note('a', 0, 0)]);
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    fireEvent.click(screen.getByRole('button', { name: 'Add card' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: /^Note/ }));
    expect(screen.getAllByText('Note')).toHaveLength(2);
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.getAllByText('Note')).toHaveLength(1);
    expect(mocks.api.saveDashboard).not.toHaveBeenCalled();
  });

  it('removes a card in edit mode', async () => {
    await renderView([note('a', 0, 0), note('b', 4, 0)]);
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    fireEvent.click(screen.getAllByRole('button', { name: 'Remove Note' })[0]);
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(mocks.api.saveDashboard).toHaveBeenCalledTimes(1));
    expect(savedCards().map((c) => c.id)).toEqual(['b']);
  });

  it('takes over the layout after a drag by the title bar and after a resize', async () => {
    // jsdom has no offsetParent, without which the grid ignores a drag.
    const offsetParent = vi
      .spyOn(HTMLElement.prototype, 'offsetParent', 'get')
      .mockReturnValue(document.body);
    await renderView([note('a', 0, 0)]);
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    const drag = (target: Element, dx: number, dy: number) => {
      fireEvent.mouseDown(target, { button: 0, clientX: 10, clientY: 10 });
      fireEvent.mouseMove(document, { clientX: 10 + dx / 2, clientY: 10 + dy / 2 });
      fireEvent.mouseMove(document, { clientX: 10 + dx, clientY: 10 + dy });
      fireEvent.mouseUp(document, { clientX: 10 + dx, clientY: 10 + dy });
    };
    const item = document.querySelector('.react-grid-item')!;
    // One column of the 1280 px grid is 96 px plus the 12 px gap; a row 56 plus 12.
    drag(item.querySelector('.dashboard-card-drag')!, 216, 0);
    drag(item.querySelector('.react-resizable-handle')!, 108, 68);
    offsetParent.mockRestore();
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(mocks.api.saveDashboard).toHaveBeenCalledTimes(1));
    expect(savedCards()).toMatchObject([{ id: 'a', x: 2, y: 0, w: 5, h: 4 }]);
  });

  it('moves the cards below up when a card is removed', async () => {
    await renderView([note('a', 0, 0), note('b', 0, 3)]);
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    fireEvent.click(screen.getAllByRole('button', { name: 'Remove Note' })[0]);
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(mocks.api.saveDashboard).toHaveBeenCalledTimes(1));
    expect(savedCards()).toMatchObject([{ id: 'b', x: 0, y: 0 }]);
  });

  it('names the edit buttons of each card after its own label', async () => {
    mocks.api.getContacts.mockResolvedValue([]);
    const rep = {
      node: { public_key: 'ab'.repeat(32), name_hint: 'Rep X' },
      metric: { source: 'repeater_telemetry', key: 'battery_volts', channel: null },
      label: '',
    };
    await renderView([
      { id: 'e1', type: 'entity.value', x: 0, y: 0, w: 3, h: 2, config: rep },
      { id: 'e2', type: 'entity.value', x: 3, y: 0, w: 3, h: 2, config: { ...rep, label: 'Roof' } },
      note('n', 6, 0),
    ]);
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    expect(
      screen.getByRole('button', { name: 'Settings for Value: Rep X · Battery' })
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Remove Value: Roof' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Settings for Note' })).toBeInTheDocument();
    expect(screen.getAllByRole('heading', { name: 'Value' })).toHaveLength(2);
  });

  it('edits a note in the settings dialog', async () => {
    await renderView([note('a', 0, 0, 'old')]);
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    fireEvent.click(screen.getByRole('button', { name: 'Settings for Note' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByRole('textbox'), { target: { value: 'new text' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Apply' }));
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(mocks.api.saveDashboard).toHaveBeenCalledTimes(1));
    expect(savedCards()[0].config).toEqual({ text: 'new text' });
  });

  it('keeps an unknown card type as a placeholder and saves it unchanged', async () => {
    const future: DashboardCard = {
      id: 'f',
      type: 'entity.gauge_v9',
      x: 4,
      y: 0,
      w: 3,
      h: 3,
      config: { node: { public_key: 'ab' }, min: -10 },
    };
    await renderView([note('a', 0, 0), future]);
    expect(screen.getByText(/not supported by this version/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(mocks.api.saveDashboard).toHaveBeenCalledTimes(1));
    expect(savedCards().find((c) => c.id === 'f')).toEqual(future);
  });

  it('stays in edit mode and shows a toast when saving fails', async () => {
    await renderView([note('a', 0, 0)]);
    mocks.api.saveDashboard.mockRejectedValue(new Error('nope'));
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(mocks.toastError).toHaveBeenCalled());
    expect(screen.getByRole('button', { name: 'Done' })).toBeInTheDocument();
  });

  it('renames in a dialog that starts with the current name', async () => {
    await renderView([note('a', 0, 0)]);
    fireEvent.click(screen.getByRole('button', { name: 'More actions' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Rename' }));
    const dialog = await screen.findByRole('dialog');
    const field = within(dialog).getByLabelText('New name for this dashboard');
    expect(field).toHaveValue('Shack');
    fireEvent.change(field, { target: { value: ' Garden ' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() =>
      expect(mocks.api.saveDashboard).toHaveBeenCalledWith('d1', 'Garden', expect.anything())
    );
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('does not rename when the dialog is cancelled', async () => {
    await renderView([note('a', 0, 0)]);
    fireEvent.click(screen.getByRole('button', { name: 'More actions' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Rename' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(mocks.api.saveDashboard).not.toHaveBeenCalled();
  });

  it('deletes after confirmation and calls onDeleted', async () => {
    const confirm = confirmMock.mockReset().mockResolvedValue(true);
    mocks.api.deleteDashboard.mockResolvedValue({ deleted: true });
    const { onDeleted } = await renderView([note('a', 0, 0)]);
    fireEvent.click(screen.getByRole('button', { name: 'More actions' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Delete' }));
    await waitFor(() => expect(onDeleted).toHaveBeenCalledTimes(1));
    expect(confirm).toHaveBeenCalled();
    expect(mocks.api.deleteDashboard).toHaveBeenCalledWith('d1');
  });

  it('does not delete when the confirmation is declined', async () => {
    confirmMock.mockReset().mockResolvedValue(false);
    const { onDeleted } = await renderView([note('a', 0, 0)]);
    fireEvent.click(screen.getByRole('button', { name: 'More actions' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Delete' }));
    await act(async () => {});
    expect(mocks.api.deleteDashboard).not.toHaveBeenCalled();
    expect(onDeleted).not.toHaveBeenCalled();
  });

  it('keeps the built-in dashboard time range local while it shows its default layout', async () => {
    mocks.api.getDashboard.mockResolvedValue({
      ...dashboard([]),
      id: 'my-node',
      name: 'My Node',
      builtin: 'my_node',
      doc: null,
    });
    render(<DashboardView dashboardId="my-node" onDeleted={vi.fn()} />);
    await screen.findByRole('heading', { name: 'My Node' });
    fireEvent.click(screen.getByRole('button', { name: '3h' }));
    expect(screen.getByRole('button', { name: '3h' })).toHaveClass('bg-primary');
    expect(mocks.api.saveDashboard).not.toHaveBeenCalled();
  });

  it('calls onDeleted when the dashboard no longer exists', async () => {
    const { ApiError } = await import('../api');
    mocks.api.getDashboard.mockRejectedValue(new ApiError('Not found', 404));
    const onDeleted = vi.fn();
    render(<DashboardView dashboardId="gone" onDeleted={onDeleted} />);
    await waitFor(() => expect(onDeleted).toHaveBeenCalledTimes(1));
  });

  it('on a phone, edit mode offers reorder and height only', async () => {
    gridWidth = 390;
    await renderView([note('a', 0, 0), note('b', 4, 0)]);
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    expect(screen.queryAllByRole('button', { name: 'Move Note right' })).toHaveLength(0);
    expect(screen.queryAllByRole('button', { name: 'Make Note wider' })).toHaveLength(0);
    fireEvent.click(screen.getAllByRole('button', { name: 'Move Note up' })[1]);
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(mocks.api.saveDashboard).toHaveBeenCalledTimes(1));
    const order = [...savedCards()].sort((p, q) => p.y - q.y || p.x - q.x).map((c) => c.id);
    expect(order).toEqual(['b', 'a']);
  });

  it('leaves out a card with nothing to show in view mode and shows it in edit mode', async () => {
    await renderView([
      { id: 'h', type: 'test.hideable', x: 0, y: 0, w: 4, h: 2, config: { hidden: true } },
      note('a', 4, 0, 'visible note'),
    ]);
    expect(screen.getByText('visible note')).toBeInTheDocument();
    expect(screen.queryByText('hideable body')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    expect(await screen.findByText('hideable body')).toBeInTheDocument();
  });

  it('draws no frame heading for an own-chrome card except in edit mode', async () => {
    await renderView([{ id: 'o', type: 'test.own', x: 0, y: 0, w: 4, h: 2, config: {} }]);
    expect(screen.getByText('own body')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Own chrome' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    expect(screen.getByRole('heading', { name: 'Own chrome' })).toBeInTheDocument();
  });

  it('shows the radio picker on a multi-radio install and hands the pick to cards', async () => {
    mocks.api.getRadioIdentities.mockResolvedValue({
      radios: [
        { id: 1, public_key: 'aa', name: 'One' },
        { id: 2, public_key: 'bb', name: 'Two' },
      ],
      has_unassigned_history: false,
    });
    await renderView([{ id: 'r', type: 'test.radio', x: 0, y: 0, w: 4, h: 2, config: {} }]);
    const picker = await screen.findByRole('combobox');
    expect(screen.getByTestId('radio-filter').textContent).toBe('null');
    fireEvent.change(picker, { target: { value: '2' } });
    expect(screen.getByTestId('radio-filter').textContent).toBe('{"radioId":2}');
  });

  it('shows no radio picker on a single-radio install', async () => {
    mocks.api.getRadioIdentities.mockResolvedValue({
      radios: [{ id: 1, public_key: 'aa', name: 'One' }],
      has_unassigned_history: false,
    });
    await renderView([{ id: 'r', type: 'test.radio', x: 0, y: 0, w: 4, h: 2, config: {} }]);
    await waitFor(() => expect(mocks.api.getRadioIdentities).toHaveBeenCalled());
    expect(screen.queryByRole('combobox')).toBeNull();
  });

  it('asks a card per config whether it follows the radio', async () => {
    mocks.api.getRadioIdentities.mockResolvedValue({
      radios: [
        { id: 1, public_key: 'aa', name: 'One' },
        { id: 2, public_key: 'bb', name: 'Two' },
      ],
      has_unassigned_history: false,
    });
    await renderView([
      { id: 'm', type: 'test.radio-maybe', x: 0, y: 0, w: 4, h: 2, config: { follow: false } },
    ]);
    expect(mocks.api.getRadioIdentities).not.toHaveBeenCalled();
    cleanup();
    await renderView([
      { id: 'm', type: 'test.radio-maybe', x: 0, y: 0, w: 4, h: 2, config: { follow: true } },
    ]);
    expect(await screen.findByRole('combobox')).toBeInTheDocument();
  });

  it('does not load the radio list when no card follows the radio', async () => {
    await renderView([note('a', 0, 0)]);
    expect(mocks.api.getRadioIdentities).not.toHaveBeenCalled();
  });

  it('gives cards an unset custom range until Apply', async () => {
    mocks.api.getRadioIdentities.mockResolvedValue({ radios: [], has_unassigned_history: false });
    await renderView([{ id: 'r', type: 'test.radio', x: 0, y: 0, w: 4, h: 2, config: {} }]);
    fireEvent.click(screen.getByRole('button', { name: 'Custom' }));
    expect(JSON.parse(screen.getByTestId('card-range').textContent!)).toEqual({
      window: 'custom',
      start: null,
      end: null,
    });
  });

  it('offers the 1y window', async () => {
    await renderView([note('a', 0, 0)]);
    expect(screen.getByRole('button', { name: '1y' })).toBeInTheDocument();
  });
});

// The grid stores its own copy of the layout and updates it in an effect, a step
// after the render. These tests press a button inside that step, which a slow
// device does by itself: there the grid once answered with its old layout, the
// draft took it, and the two swapped layouts for ever (a hung test run).
describe('DashboardView while the grid is still catching up', () => {
  const actEnv = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };
  let commits = 0;

  // act() runs all pending work at once, which hides the step (and never
  // returns from an endless loop), so React runs on its own scheduler here.
  beforeEach(() => {
    commits = 0;
    actEnv.IS_REACT_ACT_ENVIRONMENT = false;
  });
  afterEach(() => {
    actEnv.IS_REACT_ACT_ENVIRONMENT = true;
  });

  function mount(cards: DashboardCard[]) {
    const d = dashboard(cards);
    mocks.api.getDashboard.mockResolvedValue(d);
    mocks.api.saveDashboard.mockImplementation(async (_id, name, doc) => ({ ...d, name, doc }));
    render(
      <Profiler id="view" onRender={() => commits++}>
        <DashboardView dashboardId="d1" onDeleted={vi.fn()} />
      </Profiler>
    );
    actEnv.IS_REACT_ACT_ENVIRONMENT = false; // render() turns it back on
  }

  /** Resolves right after the commit that makes `ready` true, before its effects run. */
  function commitWhere(ready: () => boolean): Promise<void> {
    return new Promise((resolve) => {
      const observer = new MutationObserver(() => {
        if (!ready()) return;
        observer.disconnect();
        resolve();
      });
      observer.observe(document.body, { childList: true, subtree: true, attributes: true });
    });
  }

  /** Lets React finish; stops counting at 50 commits, so a loop fails instead of hanging. */
  async function settle() {
    for (let turn = 0; turn < 500 && commits < 50; turn++) {
      await new Promise((resolve) => setImmediate(resolve));
    }
  }

  const button = (name: string) => screen.getByRole('button', { name });

  it('settles when Edit is pressed just as a hidden card leaves the grid', async () => {
    const left = commitWhere(
      () => !!screen.queryByText('visible note') && !screen.queryByText('hideable body')
    );
    mount([
      { id: 'h', type: 'test.hideable', x: 0, y: 0, w: 4, h: 2, config: { hidden: true } },
      note('a', 4, 0, 'visible note'),
    ]);
    await left;
    const edit = button('Edit');
    commits = 0;
    edit.click();
    await settle();
    expect(commits).toBeLessThan(20);
    expect(screen.getByText('hideable body')).toBeInTheDocument();
    button('Done').click();
    await settle();
    expect(savedCards().map((c) => [c.id, c.x, c.y])).toEqual([
      ['h', 0, 0],
      ['a', 4, 0],
    ]);
  });

  // The grid starts at 1280 px and learns its real width in the same step in
  // which the hidden card leaves; on phones and tablets that alone looped.
  it.each([390, 800, 1280])('settles after loading with a hidden card at %i px', async (width) => {
    gridWidth = width;
    mount([
      { id: 'h', type: 'test.hideable', x: 0, y: 0, w: 4, h: 2, config: { hidden: true } },
      note('a', 4, 0, 'first note'),
      note('b', 8, 0, 'second note'),
      note('c', 4, 3, 'third note'),
    ]);
    await screen.findByText('third note');
    commits = 0;
    await settle();
    expect(commits).toBeLessThan(20);
    expect(document.querySelectorAll('.react-grid-item')).toHaveLength(3);
  });

  it('keeps the second of two quick moves', async () => {
    mount([note('a', 0, 0)]);
    await settle();
    button('Edit').click();
    await settle();
    const right = button('Move Note right');
    const left = button('Move Note left');
    commits = 0;
    right.click();
    await Promise.resolve(); // React commits the click here; the grid's update waits
    left.click();
    await settle();
    expect(commits).toBeLessThan(20);
    button('Done').click();
    await settle();
    expect(savedCards()[0]).toMatchObject({ id: 'a', x: 0, y: 0 });
  });
});
