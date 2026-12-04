import { describe, expect, it } from 'vitest';

import {
  observerPollInfo,
  telemetryPointSource,
} from '../components/repeater/RepeaterTelemetryHistoryPane';

describe('telemetryPointSource', () => {
  it('reads SNMP rows by their source tag', () => {
    expect(telemetryPointSource({ source: 'snmp', battery_volts: 4.3 })).toBe('snmp');
  });

  it('reads observer poll rows by their source tag', () => {
    expect(telemetryPointSource({ source: 'observer_poll', battery_volts: 3.9 })).toBe(
      'observer_poll'
    );
  });

  it('treats rows without a tag as RF', () => {
    expect(telemetryPointSource({ battery_volts: 4.0 })).toBe('rf');
    expect(telemetryPointSource({ source: 'other' })).toBe('rf');
  });
});

describe('observerPollInfo', () => {
  it('returns the provenance of an observer poll row', () => {
    const info = observerPollInfo({
      source: 'observer_poll',
      observer: {
        origin_id: '2152f8d19b791d24453242e15f2eab6cb7cffa7b6a5ed30097960e069881db12',
        name: 'Bench',
        access: 'read_only',
        poll_key_status: 'verified',
        snr: 9.2,
        rssi: -87,
      },
    });
    expect(info).toEqual({
      name: 'Bench',
      originId: '2152f8d19b791d24453242e15f2eab6cb7cffa7b6a5ed30097960e069881db12',
      access: 'read_only',
      keyStatus: 'verified',
      snr: 9.2,
      rssi: -87,
    });
  });

  it('falls back to the key prefix and unknown values', () => {
    const info = observerPollInfo({
      source: 'observer_poll',
      observer: { origin_id: 'abcdef0123456789', poll_key_status: 'weird' },
    });
    expect(info?.name).toBe('abcdef012345');
    expect(info?.keyStatus).toBe('none');
    expect(info?.access).toBeNull();
  });

  it('is null for other rows', () => {
    expect(observerPollInfo({ source: 'snmp' })).toBeNull();
    expect(observerPollInfo({ battery_volts: 4 })).toBeNull();
  });
});
