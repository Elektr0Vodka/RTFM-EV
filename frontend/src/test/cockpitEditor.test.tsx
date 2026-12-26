import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import CockpitEditor from '../cockpit/CockpitEditor';
import { getCockpitPrefs } from '../cockpit/cockpitSettings';
import { getActiveCockpit, setActiveCockpit } from '../cockpit/setup/activeCockpit';
import { setupFromCockpit } from '../cockpit/setup/applyCockpit';
import { MADE_COCKPITS_STALE_EVENT } from '../cockpit/setup/madeCockpitEvents';
import type { CockpitDocument } from '../cockpit/setup/parseCockpit';

// The server client as the editor may use it: the store of saved cockpits and
// nothing else. A call to anything else is a call to something that is not there.
const store = vi.hoisted(() => {
  const saved: { id: string; cockpit: unknown; updated_at: number; revision: number }[] = [];
  /** As the server answers: an error that carries its HTTP status. */
  const refused = (status: number, message: string) =>
    Object.assign(new Error(message), { status });
  return {
    saved,
    full: false,
    refused,
    api: {
      listMadeCockpits: vi.fn(async () => [...saved]),
      createMadeCockpit: vi.fn(async (cockpit: object) => {
        if (store.full) throw refused(409, 'At most 40 cockpits');
        const made = { id: `c0ffee${saved.length}`, cockpit, updated_at: 1, revision: 1 };
        saved.push(made);
        return made;
      }),
      saveMadeCockpit: vi.fn(async (id: string, cockpit: object, revision: number) => {
        const index = saved.findIndex((each) => each.id === id);
        if (index < 0) throw refused(404, 'Cockpit not found');
        if (saved[index].revision !== revision) {
          throw refused(409, 'The cockpit was changed somewhere else');
        }
        const made = { id, cockpit, updated_at: 2, revision: revision + 1 };
        saved[index] = made;
        return made;
      }),
      deleteMadeCockpit: vi.fn(async (id: string) => {
        const index = saved.findIndex((each) => each.id === id);
        if (index >= 0) saved.splice(index, 1);
        return { deleted: true };
      }),
    },
  };
});
vi.mock('../api', () => ({ api: store.api }));

// A theme whose own instrument colour is too close to its screen colour, when a test asks for one.
const theme = vi.hoisted(() => ({ faint: false }));
vi.mock('../cockpit/setup/themePalette', async (original) => {
  const real = await original<typeof import('../cockpit/setup/themePalette')>();
  return {
    ...real,
    readThemePalette: () => {
      const palette = real.readThemePalette();
      return theme.faint ? { ...palette, glow: palette.screen, glowDim: palette.screen } : palette;
    },
  };
});

const cockpit = (): CockpitDocument => getActiveCockpit()?.cockpit as CockpitDocument;
const slot = (id: string) => screen.getByTestId(`cockpit-editor-slot-${id}`);

async function open() {
  render(<CockpitEditor />);
  await waitFor(() => expect(store.api.listMadeCockpits).toHaveBeenCalled());
  await act(async () => {});
}

beforeEach(() => {
  localStorage.clear();
  setActiveCockpit(null);
  store.saved.length = 0;
  store.full = false;
  for (const call of Object.values(store.api)) call.mockClear();
});

describe('the cockpit editor', () => {
  it('opens on the cockpit the app starts with and stores nothing until something changes', async () => {
    await open();
    expect(within(slot('centre')).getByText('Scope')).toBeTruthy();
    expect(within(slot('left')).getByText('Radio')).toBeTruthy();
    expect(within(slot('side-left')).getByText('Empty')).toBeTruthy();
    expect(getActiveCockpit()).toBeNull();
  });

  it('a ready-made cockpit is shown at once, under its translated name', async () => {
    await open();
    fireEvent.change(screen.getByTestId('cockpit-editor-pick'), {
      target: { value: 'preset:watch' },
    });
    expect(getActiveCockpit()?.id).toBeNull();
    expect(cockpit()).toMatchObject({ name: 'Night watch', hull: 'barge' });
    // The list says what is on screen now: this cockpit, which is not saved.
    const pick = screen.getByTestId('cockpit-editor-pick') as HTMLSelectElement;
    expect(pick.selectedOptions[0].textContent).toBe('This cockpit (not saved)');
    expect(within(slot('left')).getByText('Protection')).toBeTruthy();
    expect(within(slot('side-left')).getByText('Clock')).toBeTruthy();
    // And back to the starting cockpit.
    fireEvent.change(screen.getByTestId('cockpit-editor-pick'), { target: { value: '' } });
    expect(getActiveCockpit()).toBeNull();
  });

  it('adds an instrument to a place, lets two take turns, and takes one away again', async () => {
    await open();
    // Only what fits the place is offered: the scope does not fit a small screen.
    const add = screen.getByTestId('cockpit-editor-add-side-left') as HTMLSelectElement;
    const offered = [...add.options].map((option) => option.value).filter(Boolean);
    expect(offered).toContain('clock');
    expect(offered).not.toContain('scope');
    expect(offered).not.toContain('speed');
    fireEvent.change(add, { target: { value: 'clock' } });
    expect(cockpit().slots?.['side-left']).toEqual({ instruments: ['clock'] });

    fireEvent.change(screen.getByTestId('cockpit-editor-add-left'), {
      target: { value: 'watches' },
    });
    expect(cockpit().slots?.left).toEqual({ instruments: ['radio', 'watches'] });
    // What is already there is not offered twice.
    const left = screen.getByTestId('cockpit-editor-add-left') as HTMLSelectElement;
    expect([...left.options].map((option) => option.value)).not.toContain('watches');
    // The seconds can be typed freely and are taken when the field is left.
    const turn = () => screen.getByTestId('cockpit-editor-turn-left') as HTMLInputElement;
    fireEvent.change(turn(), { target: { value: '' } });
    expect(turn().value).toBe('');
    fireEvent.change(turn(), { target: { value: '3' } });
    expect(turn().value).toBe('3');
    expect(cockpit().slots?.left?.turnSeconds).toBeUndefined();
    fireEvent.change(turn(), { target: { value: '30' } });
    fireEvent.blur(turn());
    expect(cockpit().slots?.left).toEqual({ instruments: ['radio', 'watches'], turnSeconds: 30 });
    // A number outside the range, or none, goes back to the last good one.
    for (const typed of ['900', '2', '', '12.5']) {
      fireEvent.change(turn(), { target: { value: typed } });
      fireEvent.blur(turn());
      expect(turn().value).toBe('30');
      expect(cockpit().slots?.left?.turnSeconds).toBe(30);
    }
    // Enter takes it too.
    fireEvent.change(turn(), { target: { value: '45' } });
    fireEvent.keyDown(turn(), { key: 'Enter' });
    expect(cockpit().slots?.left?.turnSeconds).toBe(45);
    fireEvent.change(turn(), { target: { value: '30' } });
    fireEvent.blur(turn());

    fireEvent.click(screen.getByTestId('cockpit-editor-remove-left-radio'));
    expect(cockpit().slots?.left?.instruments).toEqual(['watches']);
    fireEvent.click(screen.getByTestId('cockpit-editor-remove-left-watches'));
    expect(cockpit().slots?.left?.instruments).toEqual([]);
    expect(within(slot('left')).getByText('Empty')).toBeTruthy();
    // The other places were not touched.
    expect(cockpit().slots?.centre).toBeUndefined();
  });

  it('a place takes four instruments at most', async () => {
    await open();
    for (const id of ['watches', 'clock', 'protection']) {
      fireEvent.change(screen.getByTestId('cockpit-editor-add-left'), { target: { value: id } });
    }
    expect(cockpit().slots?.left?.instruments).toHaveLength(4);
    expect(screen.queryByTestId('cockpit-editor-add-left')).toBeNull();
  });

  it('the text instrument gets its line, cleaned and kept short', async () => {
    await open();
    fireEvent.change(screen.getByTestId('cockpit-editor-add-overhead'), {
      target: { value: 'text' },
    });
    const line = screen.getByTestId('cockpit-editor-text-overhead') as HTMLInputElement;
    expect(line.maxLength).toBe(48);
    fireEvent.change(line, { target: { value: 'PA0XYZ \u202e<b>' } });
    expect(cockpit().slots?.overhead?.text).toBe('PA0XYZ <b>');
    // Longer than the file allows: not taken, the last good line stays.
    fireEvent.change(line, { target: { value: 'x'.repeat(60) } });
    expect(cockpit().slots?.overhead?.text).toBe('PA0XYZ <b>');
    // A space at the end stays in the field while typing on; the file keeps the text trimmed.
    fireEvent.change(line, { target: { value: 'Field ' } });
    expect(line.value).toBe('Field ');
    expect(cockpit().slots?.overhead?.text).toBe('Field');
    fireEvent.change(line, { target: { value: 'Field day' } });
    expect(line.value).toBe('Field day');
    expect(cockpit().slots?.overhead?.text).toBe('Field day');
    // The line goes with its instrument: taken away, it is not left in the file.
    fireEvent.change(line, { target: { value: 'secret note' } });
    expect(cockpit().slots?.overhead?.text).toBe('secret note');
    fireEvent.click(screen.getByTestId('cockpit-editor-remove-overhead-text'));
    expect(cockpit().slots?.overhead).toEqual({ instruments: ['speed'] });
    expect(JSON.stringify(cockpit())).not.toContain('secret');
  });

  it('hull and warp style are choices of the file', async () => {
    await open();
    fireEvent.click(within(screen.getByTestId('cockpit-editor-hull')).getByText('Pod'));
    expect(cockpit().hull).toBe('pod');
    fireEvent.click(
      within(screen.getByTestId('cockpit-editor-warp-style')).getByText('Star field')
    );
    expect(cockpit().warp).toEqual({ style: 'field' });
    // An own warp strength starts from this browser's setting and can be given back.
    fireEvent.click(within(screen.getByTestId('cockpit-editor-own-warp')).getByRole('switch'));
    expect(cockpit().warp).toEqual({ style: 'field', intensity: 60 });
    fireEvent.click(within(screen.getByTestId('cockpit-editor-own-warp')).getByRole('switch'));
    expect(cockpit().warp).toEqual({ style: 'field' });
  });

  it('own colours: off follows the theme, on takes what is picked, and warns when it cannot be read', async () => {
    await open();
    expect(screen.queryByTestId('cockpit-editor-colour-glow')).toBeNull();
    const own = () => within(screen.getByTestId('cockpit-editor-own-colours')).getByRole('switch');
    fireEvent.click(own());
    expect(cockpit().colors).toEqual({});
    // A field that is not set shows the theme's colour.
    const glow = screen.getByTestId('cockpit-editor-colour-glow') as HTMLInputElement;
    expect(glow.value).toMatch(/^#[0-9a-f]{6}$/);
    fireEvent.change(glow, { target: { value: '#101010' } });
    fireEvent.change(screen.getByTestId('cockpit-editor-colour-screen'), {
      target: { value: '#000000' },
    });
    expect(cockpit().colors).toEqual({ glow: '#101010', screen: '#000000' });
    expect(screen.getByTestId('cockpit-editor-contrast')).toBeTruthy();
    fireEvent.click(screen.getByTestId('cockpit-editor-colours-ice'));
    expect(cockpit().colors).toMatchObject({ glow: '#9be7ff', screen: '#03121c' });
    expect(screen.queryByTestId('cockpit-editor-contrast')).toBeNull();
    // A screen in the colour of an alarm hides the alarm: the editor says so too.
    fireEvent.change(screen.getByTestId('cockpit-editor-colour-screen'), {
      target: { value: '#d9423c' },
    });
    expect(screen.getByTestId('cockpit-editor-contrast')).toBeTruthy();
    fireEvent.click(own());
    expect(cockpit().colors).toBeUndefined();
    expect(screen.queryByTestId('cockpit-editor-contrast')).toBeNull();
  });

  it('an empty name is not taken: the cockpit keeps its last one', async () => {
    await open();
    const name = screen.getByTestId('cockpit-editor-name') as HTMLInputElement;
    fireEvent.change(name, { target: { value: 'Wall screen' } });
    expect(cockpit().name).toBe('Wall screen');
    fireEvent.change(name, { target: { value: '   ' } });
    expect(cockpit().name).toBe('Wall screen');
  });

  it('saves a copy on the server, saves over it, saves as new and deletes in two steps', async () => {
    await open();
    fireEvent.change(screen.getByTestId('cockpit-editor-name'), { target: { value: 'Mine' } });
    expect(screen.queryByTestId('cockpit-editor-delete')).toBeNull();
    await act(async () => {
      fireEvent.click(screen.getByTestId('cockpit-editor-save'));
    });
    expect(store.api.createMadeCockpit).toHaveBeenCalledWith(
      expect.objectContaining({ format: 'rtfm-ev-cockpit', name: 'Mine' })
    );
    expect(getActiveCockpit()?.id).toBe('c0ffee0');
    expect(screen.getByRole('status').textContent).toContain('Mine');

    fireEvent.click(within(screen.getByTestId('cockpit-editor-hull')).getByText('Barge'));
    // A change keeps the cockpit tied to its saved copy.
    expect(getActiveCockpit()?.id).toBe('c0ffee0');
    await act(async () => {
      fireEvent.click(screen.getByTestId('cockpit-editor-save'));
    });
    expect(store.api.saveMadeCockpit).toHaveBeenCalledWith(
      'c0ffee0',
      expect.objectContaining({ hull: 'barge' }),
      1
    );
    // The next save names the revision that one made.
    expect(getActiveCockpit()?.revision).toBe(2);
    await act(async () => {
      fireEvent.click(screen.getByTestId('cockpit-editor-save-new'));
    });
    expect(store.api.createMadeCockpit).toHaveBeenCalledTimes(2);
    expect(getActiveCockpit()?.id).toBe('c0ffee1');
    expect(store.saved).toHaveLength(2);

    // Delete asks once more, and a change in between takes the question back.
    fireEvent.click(screen.getByTestId('cockpit-editor-delete'));
    expect(store.api.deleteMadeCockpit).not.toHaveBeenCalled();
    fireEvent.click(within(screen.getByTestId('cockpit-editor-hull')).getByText('Pod'));
    expect(screen.queryByTestId('cockpit-editor-delete-confirm')).toBeNull();
    fireEvent.click(screen.getByTestId('cockpit-editor-delete'));
    await act(async () => {
      fireEvent.click(screen.getByTestId('cockpit-editor-delete-confirm'));
    });
    expect(store.api.deleteMadeCockpit).toHaveBeenCalledWith('c0ffee1');
    // What is on screen stays, as a cockpit that is not saved.
    expect(getActiveCockpit()).toMatchObject({ id: null, cockpit: { name: 'Mine', hull: 'pod' } });
    expect(store.saved.map((each) => each.id)).toEqual(['c0ffee0']);
  });

  it('a saved cockpit can be picked, and what the server returns is read as a cockpit file', async () => {
    store.saved.push(
      {
        id: 'ab01',
        cockpit: { format: 'rtfm-ev-cockpit', version: 1, name: 'Shack', hull: 'pod', onload: 'x' },
        updated_at: 1,
        revision: 4,
      },
      {
        id: 'ab02',
        cockpit: { format: 'something else', name: 'Not a cockpit' },
        updated_at: 1,
        revision: 1,
      }
    );
    await open();
    const pick = screen.getByTestId('cockpit-editor-pick') as HTMLSelectElement;
    const names = [...pick.options].map((option) => option.textContent);
    expect(names).toContain('Shack');
    expect(names).not.toContain('Not a cockpit');
    fireEvent.change(pick, { target: { value: 'saved:ab01' } });
    expect(getActiveCockpit()).toEqual({
      id: 'ab01',
      revision: 4,
      cockpit: { format: 'rtfm-ev-cockpit', version: 1, name: 'Shack', hull: 'pod' },
    });
    // What it did not know in that cockpit is said, not dropped in silence.
    expect(screen.getByTestId('cockpit-editor-left-out').textContent).toContain('onload');
  });

  it('saved cockpits this version cannot read are shown, and deleted one by one in two steps', async () => {
    store.saved.push(
      { id: 'bad1', cockpit: null, updated_at: 1, revision: 1 },
      {
        id: 'new2',
        cockpit: { format: 'rtfm-ev-cockpit', version: 9, name: 'From a newer app' },
        updated_at: 1,
        revision: 1,
      },
      {
        id: 'ok03',
        cockpit: { format: 'rtfm-ev-cockpit', version: 1, name: 'Fine' },
        updated_at: 1,
        revision: 1,
      }
    );
    await open();
    const box = screen.getByTestId('cockpit-editor-unreadable');
    expect(box.textContent).toContain('this version cannot read: 2.');
    // They are not offered to pick.
    const pick = screen.getByTestId('cockpit-editor-pick') as HTMLSelectElement;
    expect([...pick.options].map((option) => option.textContent)).toContain('Fine');
    expect(pick.options).toHaveLength(5);
    fireEvent.click(screen.getByTestId('cockpit-editor-unreadable-delete-0'));
    expect(store.api.deleteMadeCockpit).not.toHaveBeenCalled();
    await act(async () => {
      fireEvent.click(screen.getByTestId('cockpit-editor-unreadable-delete-0'));
    });
    expect(store.api.deleteMadeCockpit).toHaveBeenCalledWith('bad1');
    expect(screen.getByTestId('cockpit-editor-unreadable').textContent).toContain(
      'cannot read: 1.'
    );
    expect(store.saved.map((each) => each.id)).toEqual(['new2', 'ok03']);
  });

  it('a hull or an instrument of a newer app in a saved cockpit is listed as left out, and the cockpit opens', async () => {
    store.saved.push({
      id: 'ab07',
      cockpit: {
        format: 'rtfm-ev-cockpit',
        version: 1,
        name: 'From later',
        hull: 'catamaran',
        slots: { left: { instruments: ['hologram', 'clock'] } },
        warp: { intensity: 150 },
      },
      updated_at: 1,
      revision: 1,
    });
    await open();
    fireEvent.change(screen.getByTestId('cockpit-editor-pick'), {
      target: { value: 'saved:ab07' },
    });
    const leftOut = screen.getByTestId('cockpit-editor-left-out').textContent ?? '';
    expect(leftOut).toContain('hull: catamaran');
    expect(leftOut).toContain('slots.left.instruments: hologram');
    expect(leftOut).toContain('warp.intensity: 150');
    // The cockpit has the starting hull, and the place keeps what this version knows.
    expect(cockpit().hull).toBeUndefined();
    expect(
      within(screen.getByTestId('cockpit-editor-hull'))
        .getByText('Dart')
        .getAttribute('aria-pressed')
    ).toBe('true');
    expect(cockpit().slots?.left?.instruments).toEqual(['clock']);
    // Picking something else takes the note away.
    fireEvent.change(screen.getByTestId('cockpit-editor-pick'), { target: { value: '' } });
    expect(screen.queryByTestId('cockpit-editor-left-out')).toBeNull();
  });

  it('saved in another browser meanwhile: that version stays, this one is kept beside it as a copy', async () => {
    await open();
    fireEvent.change(screen.getByTestId('cockpit-editor-name'), { target: { value: 'Shack' } });
    await act(async () => {
      fireEvent.click(screen.getByTestId('cockpit-editor-save'));
    });
    expect(getActiveCockpit()).toMatchObject({ id: 'c0ffee0', revision: 1 });
    // Another browser saves the same cockpit: the server is at revision 2 now.
    store.saved[0] = {
      ...store.saved[0],
      revision: 2,
      cockpit: { format: 'rtfm-ev-cockpit', version: 1, name: 'Shack', hull: 'pod' },
    };
    fireEvent.click(within(screen.getByTestId('cockpit-editor-hull')).getByText('Barge'));
    await act(async () => {
      fireEvent.click(screen.getByTestId('cockpit-editor-save'));
    });
    // The other browser's version was not overwritten.
    expect(store.saved[0]).toMatchObject({ revision: 2, cockpit: { hull: 'pod' } });
    // This browser's work is a second saved cockpit, and the editor is on it.
    expect(store.saved[1]).toMatchObject({ cockpit: { name: 'Shack (2)', hull: 'barge' } });
    expect(getActiveCockpit()).toMatchObject({
      id: store.saved[1].id,
      revision: 1,
      cockpit: { name: 'Shack (2)', hull: 'barge' },
    });
    expect(screen.getByRole('status').textContent).toContain('Shack (2)');
    expect(screen.getByRole('status').textContent).toMatch(/another browser/i);
  });

  it('a stale save with a full list loses nothing: the cockpit stays on screen, tied to nothing', async () => {
    await open();
    await act(async () => {
      fireEvent.click(screen.getByTestId('cockpit-editor-save'));
    });
    store.saved[0] = { ...store.saved[0], revision: 5 };
    store.full = true;
    fireEvent.click(within(screen.getByTestId('cockpit-editor-hull')).getByText('Pod'));
    await act(async () => {
      fireEvent.click(screen.getByTestId('cockpit-editor-save'));
    });
    expect(store.saved).toHaveLength(1);
    expect(store.saved[0].revision).toBe(5);
    expect(getActiveCockpit()).toMatchObject({ id: null, cockpit: { hull: 'pod' } });
    expect(screen.getByRole('status').textContent).toMatch(/list is full/i);
  });

  it('a long name still gets its copy mark inside the limit', async () => {
    await open();
    fireEvent.change(screen.getByTestId('cockpit-editor-name'), {
      target: { value: 'n'.repeat(40) },
    });
    await act(async () => {
      fireEvent.click(screen.getByTestId('cockpit-editor-save'));
    });
    store.saved[0] = { ...store.saved[0], revision: 2 };
    fireEvent.click(within(screen.getByTestId('cockpit-editor-hull')).getByText('Pod'));
    await act(async () => {
      fireEvent.click(screen.getByTestId('cockpit-editor-save'));
    });
    const name = (store.saved[1].cockpit as { name: string }).name;
    expect(name).toBe(`${'n'.repeat(36)} (2)`);
    expect([...name]).toHaveLength(40);
  });

  it('reads the list again when the server says the saved cockpits changed', async () => {
    await open();
    expect(store.api.listMadeCockpits).toHaveBeenCalledTimes(1);
    store.saved.push({
      id: 'ab09',
      cockpit: { format: 'rtfm-ev-cockpit', version: 1, name: 'From the other room' },
      updated_at: 1,
      revision: 1,
    });
    await act(async () => {
      window.dispatchEvent(new Event(MADE_COCKPITS_STALE_EVENT));
    });
    expect(store.api.listMadeCockpits).toHaveBeenCalledTimes(2);
    const pick = screen.getByTestId('cockpit-editor-pick') as HTMLSelectElement;
    expect([...pick.options].map((option) => option.textContent)).toContain('From the other room');
  });

  it('a change made while a save is under way is kept when the answer comes', async () => {
    await open();
    fireEvent.click(within(screen.getByTestId('cockpit-editor-hull')).getByText('Pod'));
    // The server takes its time.
    let answer: (made: unknown) => void = () => {};
    store.api.createMadeCockpit.mockImplementationOnce(
      (sent: object) =>
        new Promise((resolve) => {
          answer = () => {
            const made = { id: 'c0ffee9', cockpit: sent, updated_at: 1, revision: 1 };
            store.saved.push(made);
            resolve(made);
          };
        })
    );
    fireEvent.click(screen.getByTestId('cockpit-editor-save'));
    fireEvent.click(within(screen.getByTestId('cockpit-editor-hull')).getByText('Barge'));
    expect(cockpit().hull).toBe('barge');
    await act(async () => {
      answer(null);
    });
    // What was saved is the pod; what is on screen is still the barge, tied to the saved copy.
    expect(store.saved[0].cockpit).toMatchObject({ hull: 'pod' });
    expect(getActiveCockpit()).toMatchObject({
      id: 'c0ffee9',
      revision: 1,
      cockpit: { hull: 'barge' },
    });
  });

  /** A server that answers the next new save only when told to. */
  function slowSave(id: string) {
    let answer: () => void = () => {};
    store.api.createMadeCockpit.mockImplementationOnce(
      (sent: object) =>
        new Promise((resolve) => {
          answer = () => {
            const made = { id, cockpit: sent, updated_at: 1, revision: 1 };
            store.saved.push(made);
            resolve(made);
          };
        })
    );
    return () => act(async () => answer());
  }

  it('another cockpit picked while a save is under way is not tied to that saved copy', async () => {
    await open();
    fireEvent.change(screen.getByTestId('cockpit-editor-name'), { target: { value: 'MINE' } });
    const answer = slowSave('c0ffee7');
    fireEvent.click(screen.getByTestId('cockpit-editor-save'));
    // The list waits for the answer too.
    expect((screen.getByTestId('cockpit-editor-pick') as HTMLSelectElement).disabled).toBe(true);
    // Picked all the same (a second editor, a key held down): the pick stands.
    fireEvent.change(screen.getByTestId('cockpit-editor-pick'), {
      target: { value: 'preset:watch' },
    });
    await answer();
    expect((screen.getByTestId('cockpit-editor-pick') as HTMLSelectElement).disabled).toBe(false);
    expect(getActiveCockpit()).toMatchObject({ id: null, cockpit: { name: 'Night watch' } });
    // Saving Night watch makes a cockpit of its own and leaves MINE as it was saved.
    await act(async () => {
      fireEvent.click(screen.getByTestId('cockpit-editor-save'));
    });
    expect(store.api.saveMadeCockpit).not.toHaveBeenCalled();
    expect(store.saved.map((each) => (each.cockpit as CockpitDocument).name).sort()).toEqual([
      'MINE',
      'Night watch',
    ]);
  });

  it('the starting cockpit picked while a save is under way stays picked', async () => {
    await open();
    fireEvent.change(screen.getByTestId('cockpit-editor-name'), { target: { value: 'MINE' } });
    const answer = slowSave('c0ffee7');
    fireEvent.click(screen.getByTestId('cockpit-editor-save'));
    fireEvent.change(screen.getByTestId('cockpit-editor-pick'), { target: { value: '' } });
    expect(getActiveCockpit()).toBeNull();
    await answer();
    expect(getActiveCockpit()).toBeNull();
    // The saved one is in the list all the same.
    expect(store.saved).toHaveLength(1);
    expect(within(screen.getByTestId('cockpit-editor-pick')).getByText('MINE')).toBeTruthy();
  });

  it('an editor closed and opened again during a save still waits for it', async () => {
    await open();
    fireEvent.change(screen.getByTestId('cockpit-editor-name'), { target: { value: 'MINE' } });
    const answer = slowSave('c0ffee7');
    fireEvent.click(screen.getByTestId('cockpit-editor-save'));
    cleanup();
    await open();
    expect((screen.getByTestId('cockpit-editor-save') as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByTestId('cockpit-editor-save'));
    await answer();
    expect(store.api.createMadeCockpit).toHaveBeenCalledTimes(1);
    expect(store.saved).toHaveLength(1);
    // The answer is taken by the editor that is open now.
    expect((screen.getByTestId('cockpit-editor-save') as HTMLButtonElement).disabled).toBe(false);
    expect(getActiveCockpit()).toMatchObject({ id: 'c0ffee7', cockpit: { name: 'MINE' } });
    expect(screen.getByTestId('cockpit-editor-delete')).toBeTruthy();
  });

  it('a delete of a cockpit that another browser already deleted counts as done', async () => {
    await open();
    fireEvent.change(screen.getByTestId('cockpit-editor-name'), { target: { value: 'Shack' } });
    await act(async () => {
      fireEvent.click(screen.getByTestId('cockpit-editor-save'));
    });
    store.saved.length = 0;
    store.api.deleteMadeCockpit.mockRejectedValueOnce(store.refused(404, 'Cockpit not found'));
    fireEvent.click(screen.getByTestId('cockpit-editor-delete'));
    await act(async () => {
      fireEvent.click(screen.getByTestId('cockpit-editor-delete-confirm'));
    });
    expect(screen.getByRole('status').textContent).toMatch(/deleted/i);
    expect(screen.getByRole('status').textContent).not.toMatch(/did not work/i);
    expect(screen.queryByTestId('cockpit-editor-delete')).toBeNull();
    expect(getActiveCockpit()).toMatchObject({ id: null, cockpit: { name: 'Shack' } });
    // Any other failure is still said.
    await act(async () => {
      fireEvent.click(screen.getByTestId('cockpit-editor-save'));
    });
    store.api.deleteMadeCockpit.mockRejectedValueOnce(store.refused(500, 'no'));
    fireEvent.click(screen.getByTestId('cockpit-editor-delete'));
    await act(async () => {
      fireEvent.click(screen.getByTestId('cockpit-editor-delete-confirm'));
    });
    expect(screen.getByRole('status').textContent).toMatch(/did not work/i);
    expect(screen.getByTestId('cockpit-editor-delete')).toBeTruthy();
  });

  it('deleted in another browser: it says so, keeps the cockpit and saves it as a new one', async () => {
    await open();
    fireEvent.change(screen.getByTestId('cockpit-editor-name'), { target: { value: 'Shack' } });
    await act(async () => {
      fireEvent.click(screen.getByTestId('cockpit-editor-save'));
    });
    // Another browser deletes it.
    store.saved.length = 0;
    fireEvent.click(within(screen.getByTestId('cockpit-editor-hull')).getByText('Pod'));
    await act(async () => {
      fireEvent.click(screen.getByTestId('cockpit-editor-save'));
    });
    expect(screen.getByRole('status').textContent).toMatch(/deleted in another browser/i);
    expect(getActiveCockpit()).toMatchObject({ id: null, cockpit: { name: 'Shack', hull: 'pod' } });
    expect(screen.queryByTestId('cockpit-editor-delete')).toBeNull();
    // The next Save makes a new one of it, and no longer asks for the dead one.
    store.api.saveMadeCockpit.mockClear();
    await act(async () => {
      fireEvent.click(screen.getByTestId('cockpit-editor-save'));
    });
    expect(store.api.saveMadeCockpit).not.toHaveBeenCalled();
    expect(store.saved).toHaveLength(1);
    expect(getActiveCockpit()?.id).toBe(store.saved[0].id);
  });

  it('a theme whose own instrument colours are faint gives no warning while own colours are off', async () => {
    theme.faint = true;
    try {
      await open();
    } finally {
      theme.faint = false;
    }
    // Whatever the theme's palette is: with own colours off there is nothing of the user's to warn about.
    expect(screen.queryByTestId('cockpit-editor-contrast')).toBeNull();
    fireEvent.click(within(screen.getByTestId('cockpit-editor-own-colours')).getByRole('switch'));
    fireEvent.change(screen.getByTestId('cockpit-editor-colour-glow'), {
      target: { value: '#101010' },
    });
    fireEvent.change(screen.getByTestId('cockpit-editor-colour-screen'), {
      target: { value: '#000000' },
    });
    expect(screen.getByTestId('cockpit-editor-contrast')).toBeTruthy();
    fireEvent.click(within(screen.getByTestId('cockpit-editor-own-colours')).getByRole('switch'));
    expect(screen.queryByTestId('cockpit-editor-contrast')).toBeNull();
  });

  it('says which places this window shows, and lets the layout be chosen here', async () => {
    await open();
    // A wide window: all six places, none marked.
    expect(screen.getByTestId('cockpit-editor-layout-now').textContent).toMatch(/all six/i);
    expect(screen.queryByTestId('cockpit-editor-folded-left')).toBeNull();
    fireEvent.click(within(screen.getByTestId('cockpit-editor-layout')).getByText('Compact'));
    expect(getCockpitPrefs().layout).toBe('compact');
    expect(screen.getByTestId('cockpit-editor-layout-now').textContent).toMatch(/three screens/i);
    // The places without a screen of their own say where their instruments go.
    for (const folded of ['left', 'side-left', 'side-right']) {
      expect(screen.getByTestId(`cockpit-editor-folded-${folded}`).textContent).toMatch(
        /takes turns on the right screen/i
      );
    }
    for (const shown of ['centre', 'right', 'overhead']) {
      expect(screen.queryByTestId(`cockpit-editor-folded-${shown}`)).toBeNull();
    }
    // The right screen is shared in this layout, so its seconds can be set with one instrument on it.
    expect(screen.queryByTestId('cockpit-editor-turn-left')).toBeNull();
    const shared = screen.getByTestId('cockpit-editor-turn-right') as HTMLInputElement;
    expect(shared.value).toBe('12');
    fireEvent.change(shared, { target: { value: '40' } });
    fireEvent.blur(shared);
    expect(cockpit().slots?.right).toEqual({ instruments: ['chat'], turnSeconds: 40 });
    expect(setupFromCockpit(cockpit(), 'compact').right?.turnSeconds).toBe(40);
    // They can still be filled: the choice is kept for a wider window and for the turns.
    fireEvent.change(screen.getByTestId('cockpit-editor-add-left'), { target: { value: 'clock' } });
    expect(cockpit().slots?.left?.instruments).toEqual(['radio', 'clock']);
    // The layout belongs to this browser, not to the cockpit file.
    expect(JSON.stringify(cockpit())).not.toContain('compact');
    fireEvent.click(within(screen.getByTestId('cockpit-editor-layout')).getByText('Full'));
    expect(screen.queryByTestId('cockpit-editor-folded-left')).toBeNull();
  });

  it('a narrow upright window gets the compact layout by itself, and the editor says so', async () => {
    const before = { width: window.innerWidth, height: window.innerHeight };
    Object.assign(window, { innerWidth: 390, innerHeight: 844 });
    try {
      await open();
      expect(screen.getByTestId('cockpit-editor-layout-now').textContent).toMatch(/three screens/i);
      expect(screen.getByTestId('cockpit-editor-folded-side-right')).toBeTruthy();
      // Full is a choice here too: every size of window has the same choices.
      fireEvent.click(within(screen.getByTestId('cockpit-editor-layout')).getByText('Full'));
      expect(screen.queryByTestId('cockpit-editor-folded-side-right')).toBeNull();
    } finally {
      Object.assign(window, { innerWidth: before.width, innerHeight: before.height });
    }
  });

  it('a second click on Save while the first is under way does nothing', async () => {
    await open();
    fireEvent.change(screen.getByTestId('cockpit-editor-name'), { target: { value: 'Once' } });
    // A new cockpit: one entry, not two.
    await act(async () => {
      fireEvent.click(screen.getByTestId('cockpit-editor-save'));
      fireEvent.click(screen.getByTestId('cockpit-editor-save'));
    });
    expect(store.api.createMadeCockpit).toHaveBeenCalledTimes(1);
    expect(store.saved).toHaveLength(1);
    // A saved one: one save, no copy, and no word of another browser.
    fireEvent.click(within(screen.getByTestId('cockpit-editor-hull')).getByText('Pod'));
    await act(async () => {
      fireEvent.click(screen.getByTestId('cockpit-editor-save'));
      fireEvent.click(screen.getByTestId('cockpit-editor-save'));
    });
    expect(store.api.saveMadeCockpit).toHaveBeenCalledTimes(1);
    expect(store.saved).toHaveLength(1);
    expect(screen.getByRole('status').textContent).not.toMatch(/another browser/i);
    expect(screen.getByRole('status').textContent).toContain('Once');
  });

  it('says so when the list is full or the server cannot be reached, and keeps the cockpit', async () => {
    await open();
    fireEvent.click(within(screen.getByTestId('cockpit-editor-hull')).getByText('Pod'));
    store.full = true;
    await act(async () => {
      fireEvent.click(screen.getByTestId('cockpit-editor-save'));
    });
    expect(screen.getByRole('status').textContent).toMatch(/full/i);
    expect(getActiveCockpit()).toMatchObject({ id: null, cockpit: { hull: 'pod' } });
    store.full = false;
    store.api.createMadeCockpit.mockRejectedValueOnce(new Error('Network down'));
    await act(async () => {
      fireEvent.click(screen.getByTestId('cockpit-editor-save'));
    });
    expect(screen.getByRole('status').textContent).toMatch(/did not work/i);
    expect(getActiveCockpit()).toMatchObject({ id: null, cockpit: { hull: 'pod' } });
  });

  it('every control has a name, and is a control the keyboard reaches', async () => {
    await open();
    fireEvent.click(within(screen.getByTestId('cockpit-editor-own-colours')).getByRole('switch'));
    const editor = screen.getByTestId('cockpit-editor');
    const controls = editor.querySelectorAll('button, input, select');
    expect(controls.length).toBeGreaterThan(30);
    for (const control of controls) {
      const named =
        control.getAttribute('aria-label') ||
        control.textContent?.trim() ||
        control.closest('label')?.textContent?.trim() ||
        (control.id && editor.querySelector(`label[for="${control.id}"]`)?.textContent?.trim()) ||
        control.getAttribute('aria-labelledby');
      expect(named, control.outerHTML.slice(0, 120)).toBeTruthy();
      expect((control as HTMLElement).tabIndex).toBeGreaterThanOrEqual(0);
    }
  });
});
