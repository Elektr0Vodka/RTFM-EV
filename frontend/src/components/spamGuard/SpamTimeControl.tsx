import { useSyncExternalStore } from 'react';

import { useT } from '../../i18n';
import { formatDateTime } from '../../utils/dateTimeFormat';
import { SegmentedControl } from '../ui/segmented';

/** How the message lists say when: "25 min ago", or the time as chat and Packets show it. */
export type SpamTimeStyle = 'ago' | 'clock';

// One choice for both lists (Recent messages and Possibly genuine, held), per browser.
const KEY = 'rtfm-spam-time-style';
const CHANGE_EVENT = 'rtfm-spam-time-style-change';

function read(): SpamTimeStyle {
  try {
    return localStorage.getItem(KEY) === 'clock' ? 'clock' : 'ago';
  } catch {
    return 'ago';
  }
}

function save(style: SpamTimeStyle): void {
  try {
    if (style === 'ago') localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, style);
  } catch {
    // localStorage may be unavailable
  }
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

function subscribe(onChange: () => void): () => void {
  window.addEventListener(CHANGE_EVENT, onChange);
  window.addEventListener('storage', onChange);
  return () => {
    window.removeEventListener(CHANGE_EVENT, onChange);
    window.removeEventListener('storage', onChange);
  };
}

export function useSpamTimeStyle(): SpamTimeStyle {
  return useSyncExternalStore(subscribe, read, () => 'ago' as const);
}

/** "15:38:12", with the date in front when it was not today. */
export function formatClockTime(unixSeconds: number): string {
  const date = new Date(unixSeconds * 1000);
  const time = formatDateTime(date, { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  if (date.toDateString() === new Date().toDateString()) return time;
  return `${formatDateTime(date, { month: 'short', day: 'numeric' })} ${time}`;
}

export function SpamTimeControl({ 'data-testid': testId }: { 'data-testid': string }) {
  const t = useT();
  return (
    <SegmentedControl<SpamTimeStyle>
      size="xs"
      aria-label={t('spam_time_label')}
      value={useSpamTimeStyle()}
      onValueChange={save}
      data-testid={testId}
      options={[
        { value: 'ago', label: t('spam_time_ago') },
        { value: 'clock', label: t('spam_time_clock') },
      ]}
    />
  );
}
