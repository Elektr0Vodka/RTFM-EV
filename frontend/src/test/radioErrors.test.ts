import { describe, expect, it } from 'vitest';
import { errorToastText } from '../utils/radioErrors';

const t = ((key: string) => `t:${key}`) as Parameters<typeof errorToastText>[1];

describe('errorToastText', () => {
  it.each([
    'ble_pin_refused',
    'ble_pairing_failed',
    'ble_connect_after_pairing',
    'ble_connect_failed',
  ])('translates %s', (code) => {
    expect(errorToastText({ message: 'Reconnection failed', details: 'English', code }, t)).toEqual(
      {
        title: 't:toast_reconnection_failed',
        description: `t:radio_err_${code}`,
      }
    );
  });

  it.each([undefined, 'something_new'])("keeps the server's text for code %s", (code) => {
    expect(errorToastText({ message: 'Send failed', details: 'Radio busy', code }, t)).toEqual({
      title: 'Send failed',
      description: 'Radio busy',
    });
  });
});
