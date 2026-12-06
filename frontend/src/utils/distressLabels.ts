import type { TFn } from '../i18n';
import type { DistressEvent } from '../types';

/** "MAYDAY", "URGENT", "SAFETY", "ROUTINE" for MECP; "SOS" for FieldMesh and the keyword. */
export function distressHeadline(t: TFn, event: Pick<DistressEvent, 'kind' | 'severity'>): string {
  if (event.kind === 'mecp') {
    switch (event.severity) {
      case 0:
        return t('distress_severity_0');
      case 1:
        return t('distress_severity_1');
      case 2:
        return t('distress_severity_2');
      case 3:
        return t('distress_severity_3');
    }
  }
  return t('distress_kind_sos');
}

/** Where the call came from: "MECP", "FieldMesh", "Keyword". */
export function distressSource(t: TFn, kind: DistressEvent['kind']): string {
  switch (kind) {
    case 'mecp':
      return t('distress_source_mecp');
    case 'fieldmesh':
      return t('distress_source_fieldmesh');
    case 'keyword':
      return t('distress_source_keyword');
  }
}

export function hasDistressPosition(
  event: Pick<DistressEvent, 'lat' | 'lon'>
): event is { lat: number; lon: number } {
  return typeof event.lat === 'number' && typeof event.lon === 'number';
}
