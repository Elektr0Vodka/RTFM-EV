import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { beforeEach, describe, expect, it } from 'vitest';
import { HostRepeaterFilterTemplates } from '../components/settings/hostRepeater/HostRepeaterFilterTemplates';
import { FLOW_DEFAULTS } from '../filterTemplates/filterTemplates';
import type { HostRepeaterSettings } from '../types';

const LIMITS = { hops_max: 8, rate_limit: 5, rate_secs: 60, soft: 0 };
const start = {
  filter_enabled: false,
  filter_dryrun: false,
  filter_acl_bypass: 'favorites',
  filter_min_hash_bytes: 1,
  filter_malformed: false,
  filter_types: { REQ: LIMITS, GRP_TXT: { ...LIMITS, hops_max: 32, rate_limit: 20 } },
  filter_channels: [],
  filter_advert_hours: 0,
  filter_paths: [],
  filter_sender_rules: [{ pattern: 'Mine*', secs: 0, prob: 100 }],
  filter_text_rules: [],
  filter_allow: [],
  filter_watch: ['private'],
  filter_watch_keys: { private: '' },
  filter_snr_min: null,
  filter_age_minutes: 0,
  filter_loop_check: false,
  filter_path_first: 0,
  filter_forged_hops: [],
  filter_forged_run: 3,
  filter_forged_dm: false,
  filter_air_gate: false,
  filter_air_limit: 0,
  filter_keys: [],
  filter_flow: false,
  filter_flow_direct: false,
  filter_flow_acl: 4,
  filter_flow_classes: FLOW_DEFAULTS,
  filter_sweep_targets: 0,
  filter_sweep_minutes: 60,
  filter_dead_requests: 0,
  filter_dead_minutes: 10,
  filter_unscoped_hops: {},
  filter_advert_time: false,
  filter_advert_skew_minutes: 60,
  filter_whitelist_enabled: false,
  filter_whitelist: [],
  filter_whitelist_limit: 0,
  filter_whitelist_limit_hour: 0,
} as unknown as HostRepeaterSettings;

let draft = start;
let save = () => {};
let discard = () => {};

/** The settings form around it: a draft, a saved document and a dirty flag. */
function Form({ initial = start }: { initial?: HostRepeaterSettings }) {
  const [saved, setSaved] = useState(initial);
  const [value, setValue] = useState(initial);
  const [dirty, setDirty] = useState(false);
  draft = value;
  save = () => {
    setSaved(value);
    setDirty(false);
  };
  discard = () => {
    setValue(saved);
    setDirty(false);
  };
  return (
    <HostRepeaterFilterTemplates
      draft={value}
      saved={saved}
      dirty={dirty}
      set={(patch) => {
        setValue((v) => ({ ...v, ...patch }));
        setDirty(true);
      }}
    />
  );
}

const pick = (name: string) => userEvent.selectOptions(screen.getByRole('combobox'), name);
const click = (name: string) => userEvent.click(screen.getByRole('button', { name }));
const undoButton = () => screen.queryByRole('button', { name: 'Undo template' });

describe('HostRepeaterFilterTemplates', () => {
  beforeEach(() => localStorage.clear());

  it('shows what a template sets and replaces, and changes nothing by itself', async () => {
    render(<Form />);
    await pick('Spam: busy city repeater');

    const changes = within(screen.getByRole('list', { name: 'What it changes' }));
    expect(changes.getByText('Filter enabled:').parentElement).toHaveTextContent(
      'was off, becomes on'
    );
    expect(changes.getByText('Sender rules:').parentElement).toHaveTextContent(
      'was Mine* (block), becomes DeBaron* (block)'
    );
    expect(changes.getByText('REQ:').parentElement).toHaveTextContent(
      'was up to 8 hops, 5 per 60 s, becomes up to 24 hops, 10 per 60 s, tapering from 6'
    );
    expect(screen.getByText(/Ordinary traffic is hit too.*1\.2%/)).toBeInTheDocument();
    expect(changes.getByText('Loop check:').parentElement).toHaveTextContent('was off, becomes on');
    expect(screen.queryByText(/Skipped, because/)).toBeNull();
    expect(screen.getByText(/Measured without the loop check/)).toBeInTheDocument();
    expect(draft).toBe(start);
    expect(undoButton()).toBeNull();
  });

  it('starts in dry-run unless the operator unticks it', async () => {
    render(<Form />);
    await pick('Spam: persona names');
    await click('Use this template');
    expect(draft).toMatchObject({ filter_enabled: true, filter_dryrun: true });
    expect(draft.filter_watch).toEqual(['private']);
    expect(draft.filter_watch_keys).toEqual({ private: '' });

    await click('Undo template');
    await pick('Spam: persona names');
    await userEvent.click(screen.getByRole('checkbox', { name: 'Start in dry-run' }));
    await click('Use this template');
    expect(draft.filter_dryrun).toBe(false);
  });

  it('undoes before a save', async () => {
    render(<Form />);
    await pick('Spam: direct-message floods');
    await click('Use this template');
    expect(screen.getByRole('status')).toHaveTextContent('not in use yet');
    await click('Undo template');
    expect(draft).toEqual(start);
    expect(undoButton()).toBeNull();
  });

  it('undoes after a save, dry-run turned off and a page reload', async () => {
    const first = render(<Form />);
    await pick('Spam: direct-message floods');
    await click('Use this template');
    act(() => save());
    const saved = { ...draft, filter_dryrun: false };
    first.unmount();

    render(<Form initial={saved} />);
    await click('Undo template');
    expect(draft).toEqual(start);
    act(() => save());
    expect(undoButton()).toBeNull();
  });

  it('forgets a discarded template but keeps the undo of the saved one', async () => {
    render(<Form />);
    await pick('Spam: persona names');
    await click('Use this template');
    act(() => save());
    await pick('Spam: high site');
    await click('Use this template');
    act(() => discard());
    expect(screen.getByRole('status')).toHaveTextContent('from before Spam: persona names');
    await click('Undo template');
    expect(draft).toEqual(start);
  });

  it('puts the filter back to its defaults, and undoes that', async () => {
    render(<Form initial={{ ...start, filter_acl_bypass: 'contacts' }} />);
    await click('Reset the filter to its defaults');
    expect(draft).toMatchObject({
      filter_enabled: false,
      filter_sender_rules: [],
      filter_watch: [],
      filter_forged_hops: [],
      filter_acl_bypass: 'contacts', // the text says that this choice stays
    });
    expect(
      screen.queryByRole('button', { name: 'Reset the filter to its defaults' })
    ).not.toBeInTheDocument();
    await click('Undo template');
    expect(draft).toMatchObject({
      filter_sender_rules: start.filter_sender_rules,
      filter_watch: ['private'],
      filter_acl_bypass: 'contacts',
    });
  });

  it('loads a toolbox file and refuses a wrong one', async () => {
    render(<Form />);
    const input = screen.getByLabelText('Load a template file', { selector: 'input' });
    await userEvent.upload(
      input,
      new File(['{"type":"other"}'], 'bad.json', { type: 'application/json' })
    );
    expect(await screen.findByRole('alert')).toHaveTextContent('type');

    const good = {
      type: 'dmc-filter-template',
      version: 1,
      id: 'my-hilltop',
      name: 'Hilltop',
      description: 'For a high repeater.',
      author: 'Someone',
      minFirmware: 'v1.19.0.1',
      tags: [],
      settings: { enabled: true, minHashBytes: 2 },
    };
    await userEvent.upload(
      input,
      new File([JSON.stringify(good)], 'good.json', { type: 'application/json' })
    );
    expect(await screen.findByText('For a high repeater.')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.queryByText(/Ordinary traffic is hit too/)).toBeNull();
    await click('Use this template');
    expect(draft.filter_min_hash_bytes).toBe(2);
  });
});
