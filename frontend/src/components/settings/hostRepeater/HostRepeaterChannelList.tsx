import { useId, useState } from 'react';
import { useT } from '../../../i18n';
import type { HostRepeaterBlockedChannel } from '../../../types';
import { Button } from '../../ui/button';
import { Checkbox } from '../../ui/checkbox';
import { Input } from '../../ui/input';
import { Label } from '../../ui/label';

/** FILTER_CHANNEL_COUNT and FILTER_WHITELIST_COUNT. */
const MAX_CHANNELS = 16;

interface Props {
  entries: HostRepeaterBlockedChannel[];
  /** Names the list for screen readers: the page holds more than one. */
  heading: string;
  addNameLabel: string;
  addHashLabel: string;
  onChange: (entries: HostRepeaterBlockedChannel[]) => void;
}

/** A list of channels, each a name (matched on its key, or on its hash byte alone) or a
 * hash byte. */
export function HostRepeaterChannelList({
  entries,
  heading,
  addNameLabel,
  addHashLabel,
  onChange,
}: Props) {
  const t = useT();
  const [name, setName] = useState('');
  const [hash, setHash] = useState('');
  const [label, setLabel] = useState('');
  const [hashOnly, setHashOnly] = useState(false);
  const hashOnlyId = useId();

  const channelName = name.trim();
  const hashByte = hash.trim().toLowerCase();
  const full = entries.length >= MAX_CHANNELS;
  const add = (entry: HostRepeaterBlockedChannel) => onChange([...entries, entry]);

  return (
    <div role="group" aria-label={heading} className="space-y-2">
      <ul className="space-y-1">
        {entries.map((entry, i) => (
          <li key={`${entry.name || entry.hash}-${i}`} className="flex items-center gap-2 text-sm">
            {entry.name ? (
              <span>{entry.name}</span>
            ) : (
              <>
                <span className="font-mono">{entry.hash}</span>
                <span>{entry.label}</span>
              </>
            )}
            {(!entry.name || entry.hash_only) && (
              <span className="text-xs text-muted-foreground">
                {t('settings_host_repeater_channel_hash_only')}
              </span>
            )}
            <Button
              variant="link"
              size="inline"
              type="button"
              className="text-xs text-destructive underline"
              onClick={() => onChange(entries.filter((_, k) => k !== i))}
            >
              {t('settings_host_repeater_channel_remove')}
            </Button>
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap items-center gap-2">
        <Input
          aria-label={t('settings_host_repeater_channel_name_placeholder')}
          placeholder={t('settings_host_repeater_channel_name_placeholder')}
          value={name}
          onChange={(e) => setName(e.target.value)}
          className="w-52"
        />
        <Button
          type="button"
          variant="outline"
          disabled={
            full ||
            !/^(Public|#\S+)$/.test(channelName) ||
            entries.some((e) => e.name === channelName)
          }
          onClick={() => {
            add({ hash: '', label: '', name: channelName, hash_only: hashOnly });
            setHashOnly(false);
            setName('');
          }}
        >
          {addNameLabel}
        </Button>
        <Checkbox
          id={hashOnlyId}
          checked={hashOnly}
          onCheckedChange={(c) => setHashOnly(c === true)}
        />
        <Label htmlFor={hashOnlyId} className="text-xs font-normal">
          {t('settings_host_repeater_channel_name_hash_only')}
        </Label>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Input
          aria-label={t('settings_host_repeater_channel_hash_placeholder')}
          placeholder={t('settings_host_repeater_channel_hash_placeholder')}
          value={hash}
          onChange={(e) => setHash(e.target.value)}
          className="w-24 font-mono"
        />
        <Input
          aria-label={t('settings_host_repeater_channel_label_placeholder')}
          placeholder={t('settings_host_repeater_channel_label_placeholder')}
          value={label}
          onChange={(e) => setLabel(e.target.value)}
          className="w-40"
        />
        <Button
          type="button"
          variant="outline"
          disabled={
            full || !/^[0-9a-f]{2}$/.test(hashByte) || entries.some((e) => e.hash === hashByte)
          }
          onClick={() => {
            add({ hash: hashByte, label: label.trim(), name: '', hash_only: false });
            setHash('');
            setLabel('');
          }}
        >
          {addHashLabel}
        </Button>
      </div>
    </div>
  );
}
