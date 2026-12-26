import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { I18nProvider } from '../i18n';
import { SnmpLatestDashboard } from '../components/snmp/SnmpLatestDashboard';
import { SnmpValueGroups } from '../components/snmp/SnmpValueGroups';
import type { SnmpValues } from '../types';

// Older firmware: the filter group without the made-up hops and airtime gate.
const OLD: SnmpValues = { filter_enabled: 1, filter_dry_run: 0, filter_hop_limit_drops: 5 };

const ON: SnmpValues = {
  ...OLD,
  filter_forged_listed: 52,
  filter_forged_run: 3,
  filter_forged_drops: 17,
  filter_air_gate_enabled: 1,
  filter_air_gate_limit_percent: 10.5,
  filter_air_gate_drops: 8,
  filter_air_gate_over: 1,
};

const VIEWS = [
  ['dashboard', SnmpLatestDashboard],
  ['value list', SnmpValueGroups],
] as const;

describe.each(VIEWS)('made-up hops and airtime gate in the %s', (_name, View) => {
  const show = (values: SnmpValues) =>
    render(
      <I18nProvider>
        <View values={values} />
      </I18nProvider>
    );
  const text = (id: string) => screen.getByTestId(`snmp-rule-${id}`).textContent;

  it('shows settings and drops', () => {
    show(ON);
    expect(text('forged')).toContain('52 hashes listed, run 3');
    expect(text('forged')).toContain('Dropped: 17');
    expect(text('air_gate')).toContain('on, limit 10.5 % of an hour');
    expect(text('air_gate')).toContain('Neighbours at the limit: 1');
    expect(text('air_gate')).toContain('Dropped: 8');
    expect(screen.getByTestId('snmp-filter-rules-help')).toHaveTextContent('relays less');
  });

  it('says off for an empty list and a disabled gate', () => {
    show({
      ...ON,
      filter_forged_listed: 0,
      filter_air_gate_enabled: 0,
      filter_air_gate_over: 2,
    });
    expect(text('forged')).toContain('off');
    expect(text('forged')).not.toContain('run');
    expect(text('air_gate')).toContain('off, limit 10.5 % of an hour');
    // Counted with the gate off too.
    expect(text('air_gate')).toContain('Neighbours at the limit: 2');
  });

  it('says no limit set for a limit of 0', () => {
    show({ ...ON, filter_air_gate_limit_percent: 0 });
    expect(text('air_gate')).toContain('on, no limit set');
  });

  it('says unknown, never 0, for older firmware', () => {
    show(OLD);
    for (const rule of ['forged', 'air_gate']) {
      expect(text(rule)).toContain('unknown');
      expect(text(rule)).not.toMatch(/\d/);
    }
  });

  it('says unknown for single missing values', () => {
    show({
      ...ON,
      filter_forged_run: null,
      filter_forged_drops: null,
      filter_air_gate_limit_percent: null,
      filter_air_gate_over: null,
    });
    expect(text('forged')).toContain('52 hashes listed, run unknown');
    expect(text('forged')).toContain('Dropped: unknown');
    expect(text('air_gate')).toContain('on, limit unknown');
    expect(text('air_gate')).toContain('Neighbours at the limit: unknown');
  });

  it('shows nothing for a node without a packet filter', () => {
    show({ uptime_secs: 5, filter_enabled: null });
    expect(screen.queryByTestId('snmp-rule-forged')).toBeNull();
    expect(screen.queryByTestId('snmp-filter-rules-help')).toBeNull();
  });
});
