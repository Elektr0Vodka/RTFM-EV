import { FLOW_DEFAULTS } from '../../../filterTemplates/filterTemplates';
import type { HostRepeaterFlowClass, HostRepeaterSettings as Settings } from '../../../types';

const usable = (value: number, min: number, max: number, fallback: number) =>
  Number.isInteger(value) && value >= min && value <= max ? value : fallback;

/**
 * Save refuses an empty or out of range number, also one in a field that is hidden with its
 * check. Such a field gets its default back. Limits and defaults are those of the server.
 */
export function fillHidden(s: Settings): Partial<Settings> {
  const patch: Partial<Settings> = {};
  if (!s.filter_flow) {
    patch.filter_flow_acl = usable(s.filter_flow_acl, 1, 16, 4);
    patch.filter_flow_classes = { ...s.filter_flow_classes };
    for (const name of Object.keys(FLOW_DEFAULTS) as HostRepeaterFlowClass[]) {
      const { burst, secs } = s.filter_flow_classes[name];
      const usual = FLOW_DEFAULTS[name];
      patch.filter_flow_classes[name] = {
        burst: usable(burst, 0, 255, usual.burst),
        secs: usable(secs, 1, 3600, usual.secs),
      };
    }
  }
  if (s.filter_sweep_targets === 0) {
    patch.filter_sweep_minutes = usable(s.filter_sweep_minutes, 1, 1440, 60);
  }
  if (s.filter_dead_requests === 0)
    patch.filter_dead_minutes = usable(s.filter_dead_minutes, 1, 1440, 10);
  if (!s.filter_advert_time) {
    patch.filter_advert_skew_minutes = usable(s.filter_advert_skew_minutes, 1, 10080, 60);
  }
  if (s.filter_whitelist_limit === 0) {
    patch.filter_whitelist_limit_hour = usable(s.filter_whitelist_limit_hour, 0, 23, 0);
  }
  return patch;
}
