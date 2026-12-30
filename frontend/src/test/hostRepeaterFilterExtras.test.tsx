import { fireEvent, render, screen, within } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it } from 'vitest';

import { HostRepeaterFilterExtras } from '../components/settings/hostRepeater/HostRepeaterFilterExtras';
import type { TFn } from '../i18n/I18nProvider';
import { translate, type Catalog } from '../i18n/i18n';
import en from '../i18n/locales/en.json';
import type { Contact, HostRepeaterFilterStats, HostRepeaterSettings } from '../types';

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
    filter_allow: [],
    filter_watch: [],
    filter_watch_keys: {},
    filter_snr_min: null,
    filter_types: { ADVERT: {}, GRP_TXT: {} },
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
    filter_flow_classes: {
      req: { burst: 3, secs: 60 },
      conv: { burst: 6, secs: 20 },
      group: { burst: 10, secs: 12 },
      anon: { burst: 4, secs: 150 },
    },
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
    ...overrides,
  } as HostRepeaterSettings;
}

/** Holds the draft like the settings page does, so a sequence of edits can be followed. */
function setup(
  initial: Partial<HostRepeaterSettings> = {},
  stats?: HostRepeaterFilterStats,
  repeaters: Contact[] = []
) {
  const patches: Partial<HostRepeaterSettings>[] = [];
  let latest = makeDraft(initial);
  function Harness() {
    const [draft, setDraft] = useState(latest);
    return (
      <HostRepeaterFilterExtras
        draft={draft}
        stats={stats}
        repeaters={repeaters}
        contacts={repeaters}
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

  describe('path prefixes on the first hops', () => {
    const select = () => screen.queryByLabelText(t('settings_host_repeater_filter_path_first'));

    it('is only shown when there is a prefix to match', () => {
      setup();
      expect(select()).toBeNull();
    });

    it('sets how many hops are looked at', () => {
      const { current } = setup({ filter_paths: ['AB'] });
      expect(select()).toHaveValue('0');
      fireEvent.change(select()!, { target: { value: '1' } });
      expect(current().filter_path_first).toBe(1);
    });
  });

  describe('more checks', () => {
    const group = () =>
      screen.getByText(t('settings_host_repeater_filter_more_heading')).closest('details')!;

    it('is closed by default and says how many checks are on', () => {
      setup({ filter_loop_check: true, filter_unscoped_hops: { GRP_TXT: 4 } });
      expect(group().open).toBe(false);
      expect(within(group()).getByText('2 on')).toBeInTheDocument();
    });

    it('fills in the known made-up hops, says whose they are and keeps the list editable', () => {
      const { current } = setup();
      expect(
        screen.getByText(/real repeaters that had nothing to do with the spam/)
      ).toBeInTheDocument();
      // Ordinary traffic can match too: say how to find out before it is dropped.
      expect(screen.getByText(/try the list in dry-run first/)).toBeInTheDocument();
      const fill = screen.getByRole('button', { name: 'Fill in the 52 known hashes' });
      fireEvent.click(fill);
      expect(current().filter_forged_hops).toHaveLength(52);
      expect(fill).toBeDisabled();

      fireEvent.click(screen.getByRole('button', { name: 'Remove 011E' }));
      expect(current().filter_forged_hops).toHaveLength(51);
      expect(fill).toBeEnabled();
      fireEvent.click(screen.getByRole('button', { name: 'Empty the list' }));
      expect(current().filter_forged_hops).toEqual([]);
    });

    it('shows made-up hops by name, without guessing between repeaters', () => {
      const node = (name: string | null, key: string) =>
        ({ type: 2, name, public_key: key.padEnd(64, '0') }) as Contact;
      const { current } = setup(
        { filter_forged_hops: ['BEEF', 'A1B2', 'C3D4', 'E5F6'] },
        undefined,
        [
          node('Alone', 'beef'),
          node('One', 'a1b201'),
          node('Two', 'a1b202'),
          node('Three', 'a1b203'),
          node(null, 'c3d4'),
        ]
      );
      const list = screen.getByRole('list', { name: 'Made-up hops' });
      const shown = () =>
        within(list)
          .getAllByRole('listitem')
          .map((li) => li.textContent);
      const hashes = ['BEEF ×', 'A1B2 ×', 'C3D4 ×', 'E5F6 ×'];
      expect(shown()).toEqual(hashes);
      const names = screen.getByRole('button', { name: 'Show names' });
      fireEvent.click(names);
      expect(names).toHaveAttribute('aria-pressed', 'true');
      expect(shown()).toEqual(['Alone ×', 'A1B2: One / Two +1 ×', 'C3D4 ×', 'E5F6 ×']);
      expect(within(list).getByTitle('One, Two, Three')).toBeInTheDocument();
      expect(current().filter_forged_hops).toEqual(['BEEF', 'A1B2', 'C3D4', 'E5F6']);
      fireEvent.click(names);
      expect(shown()).toEqual(hashes);
    });

    it('says so when no made-up hop has a known name', () => {
      setup({ filter_forged_hops: ['BEEF'] });
      fireEvent.click(screen.getByRole('button', { name: 'Show names' }));
      expect(screen.getByText(/None of these hashes fits a repeater/)).toBeInTheDocument();
    });

    it('adds typed made-up hops all together or not at all', () => {
      const { current } = setup({ filter_forged_hops: ['BEEF'] });
      const input = screen.getByLabelText('Hashes, e.g. 011E, 01C8');
      const add = within(input.parentElement!).getByRole('button', { name: 'Add' });
      expect(add).toBeDisabled();
      fireEvent.change(input, { target: { value: 'a1b2, c3' } });
      expect(add).toBeDisabled();
      expect(screen.getByRole('alert')).toHaveTextContent('4 or 6 hex digits');
      fireEvent.change(input, { target: { value: 'a1b2, beef c3d4e5' } });
      fireEvent.click(add);
      expect(current().filter_forged_hops).toEqual(['BEEF', 'A1B2', 'C3D4E5']);
      fireEvent.change(screen.getByLabelText('Hops that must be on the list'), {
        target: { value: '4' },
      });
      expect(current().filter_forged_run).toBe(4);
    });

    it('drops direct messages too when asked, and says what that costs', () => {
      const { current } = setup({ filter_forged_hops: ['BEEF'] });
      const box = screen.getByLabelText('Drop direct messages too');
      expect(box).not.toBeChecked();
      expect(screen.getByText(/88 to 89% of the fake direct messages/)).toHaveTextContent(
        '0.26% of ordinary ones (176 of 67,274)'
      );
      fireEvent.click(box);
      expect(current()).toMatchObject({ filter_forged_dm: true, filter_forged_hops: ['BEEF'] });
      fireEvent.click(box);
      expect(current().filter_forged_dm).toBe(false);
    });

    it('sets the airtime gate and says how it differs from our own budget', () => {
      const { current } = setup();
      fireEvent.click(screen.getByLabelText('Airtime gate'));
      fireEvent.change(screen.getByLabelText('Limit per neighbor (% of an hour)'), {
        target: { value: '5' },
      });
      expect(current()).toMatchObject({ filter_air_gate: true, filter_air_limit: 5 });
      expect(screen.getByText(/it limits what this repeater sends itself/)).toBeInTheDocument();
      expect(screen.getByText('1 on')).toBeInTheDocument();
    });

    it('switches the loop and advert time checks', () => {
      const { current } = setup();
      const skew = t('settings_host_repeater_filter_advert_skew_minutes');
      expect(screen.queryByLabelText(skew)).toBeNull();
      fireEvent.click(screen.getByLabelText(t('settings_host_repeater_filter_loop_check')));
      fireEvent.click(screen.getByLabelText(t('settings_host_repeater_filter_advert_time')));
      fireEvent.change(screen.getByLabelText(skew), { target: { value: '15' } });
      expect(current()).toMatchObject({
        filter_loop_check: true,
        filter_advert_time: true,
        filter_advert_skew_minutes: 15,
      });
    });

    it('adds and removes a hop limit without a region', () => {
      const { current } = setup();
      const type = () => screen.getByLabelText(t('settings_host_repeater_filter_unscoped_type'));
      const box = block(t('settings_host_repeater_filter_unscoped_heading'));
      const add = within(box).getByText(t('settings_host_repeater_filter_add'));
      expect(type()).toHaveValue('GRP_TXT');
      expect(add).toBeDisabled();
      fireEvent.change(screen.getByLabelText(t('settings_host_repeater_filter_unscoped_hops')), {
        target: { value: '65' },
      });
      expect(add).toBeDisabled();
      fireEvent.change(screen.getByLabelText(t('settings_host_repeater_filter_unscoped_hops')), {
        target: { value: '0' },
      });
      fireEvent.click(add);
      expect(current().filter_unscoped_hops).toEqual({ GRP_TXT: 0 });
      expect(within(box).getByText('dropped from 0 hops')).toBeInTheDocument();
      expect(type()).toHaveValue('ADVERT'); // GRP_TXT has its limit now
      fireEvent.click(within(box).getByText(t('settings_host_repeater_channel_remove')));
      expect(current().filter_unscoped_hops).toEqual({});
    });

    it('leaves no number that Save refuses in a field that is hidden again', () => {
      const { current } = setup({
        filter_flow: true,
        filter_sweep_targets: 3,
        filter_dead_requests: 5,
        filter_advert_time: true,
        filter_whitelist_limit: 20,
      });
      const type = (label: string, value: string) =>
        fireEvent.change(screen.getByLabelText(label), { target: { value } });
      const name = (key: string) => t(`settings_host_repeater_filter_${key}`);
      type('Logins: In a row', '256');
      type('Logins: Refill (s)', '0');
      type(name('flow_acl'), '0');
      type(name('sweep_minutes'), '1441');
      type(name('dead_minutes'), '1440'); // the highest that is allowed
      type(name('advert_skew_minutes'), '0');
      type(name('whitelist_limit_hour'), '24');
      expect(current().filter_advert_skew_minutes).toBe(0);
      fireEvent.click(screen.getByLabelText(name('flow')));
      fireEvent.click(screen.getByLabelText(name('advert_time')));
      for (const key of ['sweep_targets', 'dead_requests', 'whitelist_limit']) type(name(key), '0');
      expect(current()).toMatchObject({
        filter_flow_acl: 4,
        filter_flow_classes: { anon: { burst: 4, secs: 150 } },
        filter_sweep_minutes: 60,
        filter_dead_minutes: 1440,
        filter_advert_skew_minutes: 60,
        filter_whitelist_limit_hour: 0,
      });
    });

    it('leaves no empty number behind in a field that is hidden again', () => {
      const { current } = setup({
        filter_flow: true,
        filter_sweep_targets: 3,
        filter_dead_requests: 5,
        filter_advert_time: true,
        filter_whitelist_limit: 20,
      });
      const type = (label: string, value: string) =>
        fireEvent.change(screen.getByLabelText(label), { target: { value } });
      const name = (key: string) => t(`settings_host_repeater_filter_${key}`);
      type('Logins: In a row', '');
      type('Logins: Refill (s)', '90');
      for (const key of [
        'flow_acl',
        'sweep_minutes',
        'dead_minutes',
        'advert_skew_minutes',
        'whitelist_limit_hour',
      ]) {
        type(name(key), '');
      }
      // Still visible: the user can see what Save objects to.
      expect(current().filter_flow_classes.anon.burst).toBeNaN();
      expect(current().filter_advert_skew_minutes).toBeNaN();
      expect(current().filter_whitelist_limit_hour).toBeNaN();
      fireEvent.click(screen.getByLabelText(name('flow')));
      fireEvent.click(screen.getByLabelText(name('advert_time')));
      for (const key of ['sweep_targets', 'dead_requests', 'whitelist_limit']) type(name(key), '0');
      expect(current()).toMatchObject({
        filter_flow: false,
        filter_flow_acl: 4,
        filter_flow_classes: { req: { burst: 3, secs: 60 }, anon: { burst: 4, secs: 90 } },
        filter_sweep_minutes: 60,
        filter_dead_minutes: 10,
        filter_advert_skew_minutes: 60,
        filter_whitelist_limit_hour: 0,
      });
    });

    it('fills the whitelist and its daily limit', () => {
      const { current } = setup();
      const list = screen.getByLabelText(t('settings_host_repeater_filter_whitelist_heading'));
      const name = within(list).getByLabelText(
        t('settings_host_repeater_channel_name_placeholder')
      );
      const addName = within(list).getByText(t('settings_host_repeater_filter_whitelist_add_name'));
      fireEvent.change(name, { target: { value: 'private' } });
      expect(addName).toBeDisabled();
      fireEvent.change(name, { target: { value: '#test' } });
      fireEvent.click(addName);
      fireEvent.change(name, { target: { value: '#test' } });
      expect(addName).toBeDisabled(); // already listed
      fireEvent.change(
        within(list).getByLabelText(t('settings_host_repeater_channel_hash_placeholder')),
        { target: { value: '5A' } }
      );
      fireEvent.click(
        within(list).getByText(t('settings_host_repeater_filter_whitelist_add_hash'))
      );
      fireEvent.click(screen.getByLabelText(t('settings_host_repeater_filter_whitelist_enabled')));
      const hour = t('settings_host_repeater_filter_whitelist_limit_hour');
      expect(screen.queryByLabelText(hour)).toBeNull();
      fireEvent.change(screen.getByLabelText(t('settings_host_repeater_filter_whitelist_limit')), {
        target: { value: '20' },
      });
      fireEvent.change(screen.getByLabelText(hour), { target: { value: '4' } });
      expect(current()).toMatchObject({
        filter_whitelist_enabled: true,
        filter_whitelist: [
          { hash: '', label: '', name: '#test' },
          { hash: '5a', label: '', name: '' },
        ],
        filter_whitelist_limit: 20,
        filter_whitelist_limit_hour: 4,
      });
    });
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

    it('stops at sixteen prefixes', () => {
      setup({ filter_paths: Array.from({ length: 16 }, (_, i) => `${10 + i}`) });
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
      const row = within(block(heading())).getByText('#hiking').closest('li') as HTMLElement;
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

  describe('watched channel by key', () => {
    const KEY = '0123456789abcdef0123456789ABCDEF';
    const heading = () => block(t('settings_host_repeater_filter_watch_heading'));
    const fill = (name: string, key: string) => {
      fireEvent.change(
        screen.getByLabelText(t('settings_host_repeater_filter_watch_placeholder')),
        { target: { value: name } }
      );
      fireEvent.change(
        screen.getByLabelText(t('settings_host_repeater_filter_watch_key_placeholder')),
        { target: { value: key } }
      );
    };
    const add = () =>
      within(heading()).getByRole('button', { name: t('settings_host_repeater_filter_add') });

    it('adds a private channel with its key and removes both together', () => {
      const { current } = setup({ filter_watch: ['#bots'] });
      fill('ops', KEY);
      fireEvent.click(add());
      expect(current().filter_watch).toEqual(['#bots', 'ops']);
      expect(current().filter_watch_keys).toEqual({ ops: KEY });
      const row = within(heading()).getByText('ops').closest('li') as HTMLElement;
      expect(row).toHaveTextContent(t('settings_host_repeater_filter_watch_key_set'));
      expect(row).not.toHaveTextContent(KEY);
      fireEvent.click(
        within(row).getByRole('button', { name: t('settings_host_repeater_channel_remove') })
      );
      expect(current().filter_watch).toEqual(['#bots']);
      expect(current().filter_watch_keys).toEqual({});
    });

    it.each([
      ['ops', ''],
      ['ops', '0123'],
      ['ops', `${KEY}0`],
      ['ops', `${KEY.slice(1)}g`],
      ['Public', KEY],
      ['two words', KEY],
    ])('refuses %j with key %j', (name, key) => {
      setup();
      fill(name, key);
      expect(add()).toBeDisabled();
    });

    it('marks a stored key the server does not return', () => {
      setup({ filter_watch: ['ops'], filter_watch_keys: { ops: '' } });
      expect(
        screen.getByText(t('settings_host_repeater_filter_watch_key_set'))
      ).toBeInTheDocument();
    });
  });

  describe('allow exceptions', () => {
    const heading = () => block(t('settings_host_repeater_filter_allow_heading'));
    const sender = () =>
      screen.getByLabelText(t('settings_host_repeater_filter_allow_placeholder'));
    const channel = () => screen.getByLabelText(t('settings_host_repeater_filter_allow_channel'));
    const add = () =>
      within(heading()).getByRole('button', { name: t('settings_host_repeater_filter_add') });

    it('adds one for every channel and one for a watched channel, and removes one', () => {
      const { current } = setup({ filter_watch: ['#bots'] });
      fireEvent.change(sender(), { target: { value: 'Alice' } });
      fireEvent.click(add());
      fireEvent.change(sender(), { target: { value: 'Alice' } });
      expect(add()).toBeDisabled(); // already allowed there
      fireEvent.change(channel(), { target: { value: '#bots' } });
      fireEvent.click(add());
      expect(current().filter_allow).toEqual([
        { pattern: 'Alice', channel: '' },
        { pattern: 'Alice', channel: '#bots' },
      ]);
      fireEvent.click(
        within(heading()).getAllByRole('button', {
          name: t('settings_host_repeater_channel_remove'),
        })[0]
      );
      expect(current().filter_allow).toEqual([{ pattern: 'Alice', channel: '#bots' }]);
    });

    it('refuses a ninth, an over-long and a two-word sender', () => {
      setup({
        filter_allow: Array.from({ length: 7 }, (_, n) => ({ pattern: `a${n}`, channel: '' })),
      });
      for (const value of ['', 'two words', 'x'.repeat(16)]) {
        fireEvent.change(sender(), { target: { value } });
        expect(add()).toBeDisabled();
      }
      fireEvent.change(sender(), { target: { value: 'eighth' } });
      fireEvent.click(add());
      fireEvent.change(sender(), { target: { value: 'ninth' } });
      expect(add()).toBeDisabled();
    });

    it('shows how often each exception let a message through', () => {
      setup(
        {
          filter_allow: [
            { pattern: 'Alice', channel: '' },
            { pattern: 'Alice', channel: 'Public' },
          ],
        },
        {
          ...stats,
          allow: [
            { pattern: 'Alice', channel: 'any', hits: 3 },
            { pattern: 'Alice', channel: 'Public', hash: '11', hits: 8 },
          ],
        }
      );
      const rows = within(heading()).getAllByRole('listitem');
      expect(rows[0]).toHaveTextContent(
        t('settings_host_repeater_filter_allow_hits', { count: 3 })
      );
      expect(rows[1]).toHaveTextContent(
        t('settings_host_repeater_filter_allow_hits', { count: 8 })
      );
    });
  });

  it('edits the minimum SNR; empty is off', () => {
    const { current } = setup();
    const input = screen.getByLabelText(t('settings_host_repeater_filter_snr'));
    expect(input).toHaveValue(null);
    fireEvent.change(input, { target: { value: '-7.5' } });
    expect(current().filter_snr_min).toBe(-7.5);
    fireEvent.change(input, { target: { value: '' } });
    expect(current().filter_snr_min).toBeNull();
  });

  it('describes the pattern fields with the syntax hint', () => {
    setup();
    const hint = t('settings_host_repeater_filter_pattern_hint');
    for (const kind of ['sender', 'text', 'allow']) {
      expect(
        screen.getByLabelText(t(`settings_host_repeater_filter_${kind}_placeholder`))
      ).toHaveAccessibleDescription(hint);
    }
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
