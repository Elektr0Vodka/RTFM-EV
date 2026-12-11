import { fireEvent, render, screen, within } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it } from 'vitest';

import { HostRepeaterFilterExtras } from '../components/settings/hostRepeater/HostRepeaterFilterExtras';
import type { TFn } from '../i18n/I18nProvider';
import { translate, type Catalog } from '../i18n/i18n';
import en from '../i18n/locales/en.json';
import type { HostRepeaterFilterStats, HostRepeaterSettings } from '../types';

const t: TFn = (key, params) =>
  translate({ en: en as unknown as Catalog, nl: {}, de: {} }, 'en', key, params);

function makeDraft(overrides: Partial<HostRepeaterSettings> = {}): HostRepeaterSettings {
  return {
    filter_dryrun: false,
    filter_advert_hours: 24,
    filter_age_minutes: 60,
    filter_paths: [],
    filter_sender_rules: [],
    filter_text_rules: [],
    filter_watch: [],
    ...overrides,
  } as HostRepeaterSettings;
}

/** Holds the draft like the settings page does, so a sequence of edits can be followed. */
function setup(initial: Partial<HostRepeaterSettings> = {}, stats?: HostRepeaterFilterStats) {
  const patches: Partial<HostRepeaterSettings>[] = [];
  let latest = makeDraft(initial);
  function Harness() {
    const [draft, setDraft] = useState(latest);
    return (
      <HostRepeaterFilterExtras
        draft={draft}
        stats={stats}
        set={(patch) => {
          patches.push(patch);
          latest = { ...latest, ...patch };
          setDraft(latest);
        }}
      />
    );
  }
  render(<Harness />);
  return { patches, current: () => latest };
}

/** The block under a heading (paths, sender rules, text rules, watch list). */
function block(heading: string): HTMLElement {
  return screen.getByText(heading).parentElement as HTMLElement;
}

const stats = {
  paths: [{ prefix: 'AB', drops: 5 }],
  senders: [{ pattern: 'spammer', drops: 9, pass: 1 }],
  texts: [],
} as unknown as HostRepeaterFilterStats;

describe('HostRepeaterFilterExtras', () => {
  it('shows the dry-run switch, the two limits and the empty lists', () => {
    setup();
    expect(
      screen.getByRole('checkbox', { name: t('settings_host_repeater_filter_dryrun') })
    ).not.toBeChecked();
    expect(screen.getByLabelText(t('settings_host_repeater_filter_advert_hours'))).toHaveValue(24);
    expect(screen.getByLabelText(t('settings_host_repeater_filter_age'))).toHaveValue(60);
    expect(screen.queryAllByRole('listitem')).toHaveLength(0);
    expect(
      screen.getByRole('button', { name: t('settings_host_repeater_channel_add') })
    ).toBeDisabled();
  });

  it('turns dry-run on and sends the number fields to the draft', () => {
    const { patches } = setup();
    fireEvent.click(
      screen.getByRole('checkbox', { name: t('settings_host_repeater_filter_dryrun') })
    );
    expect(patches[patches.length - 1]).toEqual({ filter_dryrun: true });
    fireEvent.change(screen.getByLabelText(t('settings_host_repeater_filter_advert_hours')), {
      target: { value: '48' },
    });
    expect(patches[patches.length - 1]).toEqual({ filter_advert_hours: 48 });
    fireEvent.change(screen.getByLabelText(t('settings_host_repeater_filter_age')), {
      target: { value: '' },
    });
    expect(patches[patches.length - 1]?.filter_age_minutes).toBeNaN();
  });

  it('shows an empty box for a limit that is not a number', () => {
    setup({ filter_advert_hours: NaN });
    expect(screen.getByLabelText(t('settings_host_repeater_filter_advert_hours'))).toHaveValue(
      null
    );
  });

  describe('blocked path prefixes', () => {
    const input = () => screen.getByLabelText(t('settings_host_repeater_filter_path_placeholder'));
    const addButton = () =>
      screen.getByRole('button', { name: t('settings_host_repeater_channel_add') });

    it('adds a valid hex prefix in upper case and clears the box', () => {
      const { current } = setup();
      fireEvent.change(input(), { target: { value: ' ab12 ' } });
      expect(addButton()).toBeEnabled();
      fireEvent.click(addButton());
      expect(current().filter_paths).toEqual(['AB12']);
      expect(input()).toHaveValue('');
      expect(screen.getByText('AB12')).toBeInTheDocument();
    });

    it.each(['A', 'xyz1', 'AABBCCDDEE', ''])('refuses %j', (value) => {
      setup();
      fireEvent.change(input(), { target: { value } });
      expect(addButton()).toBeDisabled();
    });

    it('refuses a duplicate prefix', () => {
      setup({ filter_paths: ['AB'] });
      fireEvent.change(input(), { target: { value: 'ab' } });
      expect(addButton()).toBeDisabled();
    });

    it('stops at eight prefixes', () => {
      setup({ filter_paths: ['01', '02', '03', '04', '05', '06', '07', '08'] });
      fireEvent.change(input(), { target: { value: 'ff' } });
      expect(addButton()).toBeDisabled();
    });

    it('removes a prefix and shows its drop count', () => {
      const { current } = setup({ filter_paths: ['AB', 'CD'] }, stats);
      expect(
        screen.getByText(t('settings_host_repeater_filter_drops', { count: 5 }))
      ).toBeInTheDocument();
      const item = screen.getByText('AB').closest('li') as HTMLElement;
      fireEvent.click(
        within(item).getByRole('button', { name: t('settings_host_repeater_channel_remove') })
      );
      expect(current().filter_paths).toEqual(['CD']);
    });
  });

  describe.each([
    [
      'sender',
      'settings_host_repeater_filter_sender_heading',
      'settings_host_repeater_filter_sender_placeholder',
      'filter_sender_rules',
    ],
    [
      'text',
      'settings_host_repeater_filter_text_heading',
      'settings_host_repeater_filter_text_placeholder',
      'filter_text_rules',
    ],
  ] as const)('%s rules', (_kind, headingKey, placeholderKey, field) => {
    const heading = t(headingKey);
    const pattern = () => within(block(heading)).getByLabelText(t(placeholderKey));
    const secs = () =>
      within(block(heading)).getByLabelText(
        `${heading} ${t('settings_host_repeater_filter_rule_secs')}`
      );
    const prob = () =>
      within(block(heading)).getByLabelText(
        `${heading} ${t('settings_host_repeater_filter_rule_prob')}`
      );
    const add = () =>
      within(block(heading)).getByRole('button', { name: t('settings_host_repeater_filter_add') });

    it('adds a block rule by default and resets the form', () => {
      const { current } = setup();
      fireEvent.change(pattern(), { target: { value: 'spam' } });
      fireEvent.click(add());
      expect(current()[field]).toEqual([{ pattern: 'spam', secs: 0, prob: 100 }]);
      expect(pattern()).toHaveValue('');
      expect(secs()).toHaveValue(0);
      expect(prob()).toHaveValue(100);
      const row = screen.getByText('spam').closest('li') as HTMLElement;
      expect(
        within(row).getByText(t('settings_host_repeater_filter_rule_block'))
      ).toBeInTheDocument();
    });

    it('adds a throttle rule with a share and describes it', () => {
      setup();
      fireEvent.change(pattern(), { target: { value: 'bot' } });
      fireEvent.change(secs(), { target: { value: '30' } });
      fireEvent.change(prob(), { target: { value: '50' } });
      fireEvent.click(add());
      expect(
        screen.getByText(`${t('settings_host_repeater_filter_rule_throttle', { secs: 30 })} 50%`)
      ).toBeInTheDocument();
    });

    it.each([
      ['an empty pattern', '', '0', '100'],
      ['a pattern with a space', 'a b', '0', '100'],
      ['seconds above 65535', 'x', '65536', '100'],
      ['fractional seconds', 'x', '1.5', '100'],
      ['a share of 0', 'x', '0', '0'],
      ['a share above 100', 'x', '0', '101'],
    ])('refuses %s', (_label, p, s, pr) => {
      setup();
      fireEvent.change(pattern(), { target: { value: p } });
      fireEvent.change(secs(), { target: { value: s } });
      fireEvent.change(prob(), { target: { value: pr } });
      expect(add()).toBeDisabled();
    });

    it('refuses a pattern longer than the firmware allows, counted in bytes', () => {
      setup();
      const max = field === 'filter_sender_rules' ? 15 : 23;
      fireEvent.change(pattern(), { target: { value: 'a'.repeat(max) } });
      expect(add()).toBeEnabled();
      fireEvent.change(pattern(), { target: { value: 'a'.repeat(max - 1) + 'é' } });
      expect(add()).toBeDisabled();
    });

    it('refuses a duplicate pattern', () => {
      setup({ [field]: [{ pattern: 'dup', secs: 0, prob: 100 }] });
      fireEvent.change(pattern(), { target: { value: 'dup' } });
      expect(add()).toBeDisabled();
    });

    it('stops at eight rules', () => {
      setup({
        [field]: Array.from({ length: 8 }, (_, i) => ({ pattern: `r${i}`, secs: 0, prob: 100 })),
      });
      fireEvent.change(pattern(), { target: { value: 'ninth' } });
      expect(add()).toBeDisabled();
    });

    it('removes the chosen rule and keeps the others in order', () => {
      const { current } = setup({
        [field]: [
          { pattern: 'one', secs: 0, prob: 100 },
          { pattern: 'two', secs: 0, prob: 100 },
          { pattern: 'three', secs: 0, prob: 100 },
        ],
      });
      const row = screen.getByText('two').closest('li') as HTMLElement;
      fireEvent.click(
        within(row).getByRole('button', { name: t('settings_host_repeater_channel_remove') })
      );
      expect(current()[field]?.map((r) => r.pattern)).toEqual(['one', 'three']);
    });
  });

  it('refuses the bare "^" text rule but lets a sender rule use it', () => {
    setup();
    const text = t('settings_host_repeater_filter_text_heading');
    const sender = t('settings_host_repeater_filter_sender_heading');
    fireEvent.change(
      within(block(text)).getByLabelText(t('settings_host_repeater_filter_text_placeholder')),
      {
        target: { value: '^' },
      }
    );
    expect(
      within(block(text)).getByRole('button', { name: t('settings_host_repeater_filter_add') })
    ).toBeDisabled();
    fireEvent.change(
      within(block(sender)).getByLabelText(t('settings_host_repeater_filter_sender_placeholder')),
      {
        target: { value: '^' },
      }
    );
    expect(
      within(block(sender)).getByRole('button', { name: t('settings_host_repeater_filter_add') })
    ).toBeEnabled();
  });

  it('shows the drop and pass counts of a rule that has statistics', () => {
    setup({ filter_sender_rules: [{ pattern: 'spammer', secs: 0, prob: 100 }] }, stats);
    expect(
      screen.getByText(t('settings_host_repeater_filter_rule_stats', { drops: 9, passes: 1 }))
    ).toBeInTheDocument();
  });

  describe('watch list', () => {
    const heading = () => t('settings_host_repeater_filter_watch_heading');
    const input = () =>
      within(block(heading())).getByLabelText(t('settings_host_repeater_filter_watch_placeholder'));
    const add = () =>
      within(block(heading())).getByRole('button', {
        name: t('settings_host_repeater_filter_add'),
      });

    it('adds a channel name that starts with # and removes it again', () => {
      const { current } = setup();
      fireEvent.change(input(), { target: { value: ' #hiking ' } });
      fireEvent.click(add());
      expect(current().filter_watch).toEqual(['#hiking']);
      const row = screen.getByText('#hiking').closest('li') as HTMLElement;
      fireEvent.click(
        within(row).getByRole('button', { name: t('settings_host_repeater_channel_remove') })
      );
      expect(current().filter_watch).toEqual([]);
    });

    it.each(['hiking', '#', '#a b', `#${'a'.repeat(31)}`])('refuses %j', (value) => {
      setup();
      fireEvent.change(input(), { target: { value } });
      expect(add()).toBeDisabled();
    });

    it('refuses a duplicate and a fifth name', () => {
      setup({ filter_watch: ['#a'] });
      fireEvent.change(input(), { target: { value: '#a' } });
      expect(add()).toBeDisabled();
    });

    it('stops at four names', () => {
      setup({ filter_watch: ['#a', '#b', '#c', '#d'] });
      fireEvent.change(input(), { target: { value: '#e' } });
      expect(add()).toBeDisabled();
    });
  });

  it('gives every field and button an accessible name', () => {
    setup(
      {
        filter_paths: ['AB'],
        filter_sender_rules: [{ pattern: 's', secs: 0, prob: 100 }],
        filter_text_rules: [{ pattern: 't', secs: 5, prob: 100 }],
        filter_watch: ['#w'],
      },
      stats
    );
    const controls = [
      ...screen.getAllByRole('textbox'),
      ...screen.getAllByRole('spinbutton'),
      ...screen.getAllByRole('checkbox'),
      ...screen.getAllByRole('button'),
    ];
    expect(controls.length).toBeGreaterThan(15);
    for (const control of controls) expect(control).toHaveAccessibleName();
  });
});
