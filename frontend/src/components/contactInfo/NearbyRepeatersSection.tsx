import { useMemo } from 'react';
import { getContactDisplayName } from '../../utils/pubkey';
import { isValidLocation, calculateDistance, formatDistance } from '../../utils/pathUtils';
import { type TFn } from '../../i18n';
import { CONTACT_TYPE_REPEATER } from '../../types';
import type { Contact } from '../../types';
import { SectionLabel } from './ContactInfoParts';

export function NearbyRepeatersSection({
  t,
  contact,
  contacts,
  distanceUnit,
}: {
  t: TFn;
  contact: Contact;
  contacts: Contact[];
  distanceUnit: import('../../utils/distanceUnits').DistanceUnit;
}) {
  const nearby = useMemo(() => {
    const sevenDaysAgo = Math.floor(Date.now() / 1000) - 7 * 86400;
    const results: Array<{ name: string; publicKey: string; distance: number }> = [];
    for (const other of contacts) {
      const heardAt = Math.max(other.last_seen ?? 0, other.last_advert ?? 0);
      if (
        other.public_key === contact.public_key ||
        other.type !== CONTACT_TYPE_REPEATER ||
        !isValidLocation(other.lat, other.lon) ||
        heardAt < sevenDaysAgo
      ) {
        continue;
      }
      const dist = calculateDistance(contact.lat, contact.lon, other.lat, other.lon);
      if (dist !== null) {
        results.push({
          name: getContactDisplayName(
            other.name,
            other.public_key,
            other.last_advert,
            other.nickname
          ),
          publicKey: other.public_key,
          distance: dist,
        });
      }
    }
    results.sort((a, b) => a.distance - b.distance);
    return results.slice(0, 5);
  }, [contact.public_key, contact.lat, contact.lon, contacts]);

  if (nearby.length === 0) return null;

  return (
    <div className="px-5 py-3 border-b border-border">
      <SectionLabel>{t('contact_nearest_repeaters_geo')}</SectionLabel>
      <div className="space-y-1">
        {nearby.map((r) => (
          <div key={r.publicKey} className="flex justify-between items-center text-sm">
            <span className="truncate">{r.name}</span>
            <span className="text-xs text-muted-foreground shrink-0 ml-2">
              {formatDistance(r.distance, distanceUnit)}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}
