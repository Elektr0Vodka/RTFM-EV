import type { TFn } from '../i18n';
import { codedErrorText } from './localizedError';

/**
 * Codes `POST /lan-discovery/scan` answers next to its English `detail`
 * (`code` and `params` in the body, see `app/routers/lan_discovery.py`).
 */
const LAN_SCAN_ERROR_KEYS: Readonly<Record<string, string>> = {
  scan_busy: 'lan_scan_err_busy',
  scan_no_check: 'lan_scan_err_no_check',
  scan_targets_empty: 'lan_scan_err_targets_empty',
  scan_target_invalid: 'lan_scan_err_target_invalid',
  scan_target_not_ipv4: 'lan_scan_err_target_not_ipv4',
  scan_network_too_large: 'lan_scan_err_network_too_large',
  scan_too_many_addresses: 'lan_scan_err_too_many_addresses',
  scan_not_unicast: 'lan_scan_err_not_unicast',
  scan_not_local: 'lan_scan_err_not_local',
  // Not a refusal: `status.error` of a scan that stopped on an unexpected failure.
  scan_failed: 'lan_scan_err_failed',
};

/** The refusal in the user's language; an unknown code shows the server's English text. */
export function lanScanErrorText(err: unknown, t: TFn): string {
  return codedErrorText(err, t, LAN_SCAN_ERROR_KEYS);
}
