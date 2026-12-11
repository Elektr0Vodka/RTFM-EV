import { useT } from '../../i18n';
import { CHANNEL_FINDER_ENTRY } from '../../navigation/pageRegistry';
import { cn } from '@/lib/utils';

/** The Channel Finder's menu text: show or hide, and whether it is working. */
export function ChannelFinderLabel({ open, running }: { open: boolean; running: boolean }) {
  const t = useT();
  return (
    <>
      {t(open ? CHANNEL_FINDER_ENTRY.hideTitleKey : CHANNEL_FINDER_ENTRY.titleKey)}
      <span className={cn('ml-1 text-tiny', running ? 'text-primary' : 'text-muted-foreground')}>
        {t(running ? 'chat_cracker_status_running' : 'chat_cracker_status_idle')}
      </span>
    </>
  );
}
