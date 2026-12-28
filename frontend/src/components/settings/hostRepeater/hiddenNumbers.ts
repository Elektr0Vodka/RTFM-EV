import { FLOW_DEFAULTS } from '../../../filterTemplates/filterTemplates';
import type { HostRepeaterFlowClass, HostRepeaterSettings as Settings } from '../../../types';

const filled = (value: number, fallback: number) => (Number.isFinite(value) ? value : fallback);

/**
 * Save refuses an empty number, also one in a field that is hidden with its check. Such a
 * field gets its default back. The defaults are those of the server.
 */
export function fillHidden(s: Settings): Partial<Settings> {
  const patch: Partial<Settings> = {};
  if (!s.filter_flow) {
    patch.filter_flow_acl = filled(s.filter_flow_acl, 4);
    patch.filter_flow_classes = { ...s.filter_flow_classes };
    for (const name of Object.keys(FLOW_DEFAULTS) as HostRepeaterFlowClass[]) {
      const { burst, secs } = s.filter_flow_classes[name];
      const usual = FLOW_DEFAULTS[name];
      patch.filter_flow_classes[name] = {
        burst: filled(burst, usual.burst),
        secs: filled(secs, usual.secs),
      };
    }
  }
  if (s.filter_sweep_targets === 0) {
    patch.filter_sweep_minutes = filled(s.filter_sweep_minutes, 60);
  }
  if (s.filter_dead_requests === 0) patch.filter_dead_minutes = filled(s.filter_dead_minutes, 10);
  if (!s.filter_advert_time) {
    patch.filter_advert_skew_minutes = filled(s.filter_advert_skew_minutes, 60);
  }
  if (s.filter_whitelist_limit === 0) {
    patch.filter_whitelist_limit_hour = filled(s.filter_whitelist_limit_hour, 0);
  }
  return patch;
}
