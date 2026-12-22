import type { TFn } from '../i18n';

/** Codes the server sends with a failed Bluetooth connect (`BLE_ERROR_TEXT` in `app/radio.py`). */
const RADIO_ERROR_KEYS: Readonly<Record<string, string>> = {
  ble_pin_refused: 'radio_err_ble_pin_refused',
  ble_pairing_failed: 'radio_err_ble_pairing_failed',
  ble_connect_after_pairing: 'radio_err_ble_connect_after_pairing',
  ble_connect_failed: 'radio_err_ble_connect_failed',
};

export interface ErrorToast {
  message: string;
  details?: string;
  code?: string;
}

/** Title and text of an error toast; without a known code the server's own English. */
export function errorToastText(
  error: ErrorToast,
  t: TFn
): { title: string; description: string | undefined } {
  const key = error.code ? RADIO_ERROR_KEYS[error.code] : undefined;
  if (!key) return { title: error.message, description: error.details };
  return { title: t('toast_reconnection_failed'), description: t(key) };
}
