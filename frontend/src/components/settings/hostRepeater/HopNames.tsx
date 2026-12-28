import { useMemo, useState } from 'react';
import { useT } from '../../../i18n';
import type { Contact } from '../../../types';
import { findContactsByPrefix } from '../../../utils/pathUtils';
import { getContactDisplayName } from '../../../utils/pubkey';
import { ToggleChip } from '../../ui/toggle-chip';

/** Names shown when a hash fits more than one repeater; the rest is a number. */
const MAX_NAMES = 2;

interface HopNames {
  on: boolean;
  toggle: () => void;
  /** Hash (upper case) to the names of the repeaters it fits; filled while `on`. */
  names: Map<string, string[]>;
}

/** The names a list of hop hashes can be shown as, and whether they are shown. */
export function useHopNames(hashes: readonly string[], repeaters: Contact[]): HopNames {
  const [on, setOn] = useState(false);
  const names = useMemo(() => {
    const found = new Map<string, string[]>();
    if (!on) return found;
    for (const hash of hashes) {
      const matches = findContactsByPrefix(hash, repeaters);
      // A repeater without a name says no more than its hash does.
      if (!matches.some((c) => c.name)) continue;
      found.set(
        hash.toUpperCase(),
        matches.map((c) => getContactDisplayName(c.name, c.public_key))
      );
    }
    return found;
  }, [on, hashes, repeaters]);
  return { on, toggle: () => setOn((v) => !v), names };
}

/** The button that switches a list between hashes and names. */
export function HopNamesToggle({ hops }: { hops: HopNames }) {
  const t = useT();
  return (
    <div className="flex flex-wrap items-center gap-2">
      <ToggleChip pressed={hops.on} onClick={hops.toggle}>
        {t('settings_host_repeater_hop_names')}
      </ToggleChip>
      {hops.on && (
        <span className="text-xs text-muted-foreground">
          {t(
            hops.names.size === 0
              ? 'settings_host_repeater_hop_names_none'
              : 'settings_host_repeater_hop_names_desc'
          )}
        </span>
      )}
    </div>
  );
}

/**
 * One hop: its name when exactly one known repeater fits, the hash with the candidates
 * when more do (never a guess), and the hash alone when none does.
 */
export function HopLabel({
  hash,
  hops,
  className,
}: {
  hash: string;
  hops: HopNames;
  className?: string;
}) {
  const hex = hash.toUpperCase();
  const names = hops.names.get(hex);
  if (!names) return <span className="font-mono">{hex}</span>;
  if (names.length === 1) {
    return (
      <span className={className} title={hex}>
        {names[0]}
      </span>
    );
  }
  const more = names.length - MAX_NAMES;
  return (
    <span className={className} title={names.join(', ')}>
      <span className="font-mono">{hex}</span>: {names.slice(0, MAX_NAMES).join(' / ')}
      {more > 0 && ` +${more}`}
    </span>
  );
}

/**
 * The start of a public key, with the contact it belongs to. A key rule works for any
 * node, so one that is not a contact is only shown as such.
 */
export function KeyName({ prefix, contacts }: { prefix: string; contacts: Contact[] }) {
  const t = useT();
  const names = findContactsByPrefix(prefix, contacts, false).map((c) =>
    getContactDisplayName(c.name, c.public_key)
  );
  return (
    <>
      <span className="font-mono text-xs">{prefix}</span>{' '}
      <span className="break-words">
        {names.join(' / ') || `(${t('settings_host_repeater_filter_key_unknown')})`}
      </span>
    </>
  );
}
