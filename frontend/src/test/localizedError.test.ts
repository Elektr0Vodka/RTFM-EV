import { describe, expect, it } from 'vitest';

import { CommandRefusedError } from '../utils/serialCli';
import { codedErrorText, errorText, LocalizedError } from '../utils/localizedError';
import { lanScanErrorText } from '../utils/lanScanErrors';
import en from '../i18n/locales/en.json';
import nl from '../i18n/locales/nl.json';
import de from '../i18n/locales/de.json';

const t = (key: string, params?: Record<string, string | number>) =>
  `[${key}${params ? ' ' + JSON.stringify(params) : ''}]`;

describe('errorText', () => {
  it('translates an error that carries a key', () => {
    expect(errorText(new LocalizedError('serial_port_not_open', 'The port is not open'), t)).toBe(
      '[serial_port_not_open]'
    );
  });

  it('passes the command word of a refused command as a parameter', () => {
    const err = new CommandRefusedError('erase all');
    expect(err.message).toBe('This command is not sent over the cable: erase');
    expect(errorText(err, t)).toBe('[serial_command_refused {"command":"erase"}]');
  });

  it('keeps the message of other errors and non-errors', () => {
    expect(errorText(new Error('boom'), t)).toBe('boom');
    expect(errorText('plain', t)).toBe('plain');
  });

  it('has every key in EN, NL and DE', () => {
    for (const key of [
      'serial_command_refused',
      'serial_port_unusable',
      'serial_port_not_open',
      'fleet_usb_read_unfinished',
      'fleet_usb_not_connected',
      'wardrive_position_unavailable',
      'wardrive_gps_serial_unavailable',
      'wardrive_position_error',
    ]) {
      for (const catalog of [en, nl, de] as Array<Record<string, unknown>>) {
        expect(typeof catalog[key]).toBe('string');
      }
    }
  });
});

describe('codedErrorText', () => {
  const keys = { known: 'some_key' };

  it('translates a known code with its params', () => {
    const err = Object.assign(new Error('English'), { code: 'known', params: { n: 3 } });
    expect(codedErrorText(err, t, keys)).toBe('[some_key {"n":3}]');
  });

  it('falls back to the error text for an unknown code or none', () => {
    expect(codedErrorText(Object.assign(new Error('English'), { code: 'other' }), t, keys)).toBe(
      'English'
    );
    expect(codedErrorText(new Error('English'), t, keys)).toBe('English');
    expect(codedErrorText('plain', t, keys)).toBe('plain');
    // Names on the prototype are not codes.
    expect(codedErrorText(Object.assign(new Error('E'), { code: 'toString' }), t, keys)).toBe('E');
  });
});

describe('lanScanErrorText', () => {
  const codes: Record<string, Record<string, string | number>> = {
    scan_busy: {},
    scan_no_check: {},
    scan_targets_empty: {},
    scan_target_invalid: { entry: 'x' },
    scan_target_not_ipv4: { entry: 'x' },
    scan_network_too_large: { entry: 'x', max: 1024 },
    scan_too_many_addresses: { max: 1024 },
    scan_not_unicast: { entry: 'x' },
    scan_not_local: { entry: 'x' },
  };

  it('has a text in EN, NL and DE for every code the server answers', () => {
    for (const [code, params] of Object.entries(codes)) {
      const err = Object.assign(new Error('English'), { code, params });
      const key = lanScanErrorText(err, t).replace(/^\[(\S+).*$/, '$1');
      expect(key).toMatch(/^lan_scan_err_/);
      for (const catalog of [en, nl, de] as unknown as Array<Record<string, string>>) {
        expect(typeof catalog[key]).toBe('string');
        for (const name of Object.keys(params)) {
          expect(catalog[key]).toContain(`{${name}}`);
        }
      }
    }
  });
});
