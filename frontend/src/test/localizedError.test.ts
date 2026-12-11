import { describe, expect, it } from 'vitest';

import { CommandRefusedError } from '../utils/serialCli';
import { errorText, LocalizedError } from '../utils/localizedError';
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
