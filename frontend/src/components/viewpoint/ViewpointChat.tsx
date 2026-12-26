/**
 * A channel while the viewpoint is an observer or Merged: the messages those sources
 * heard. Its own component, not the regular chat with other messages in it: that one
 * makes links, looks up previews, loads pictures, translates and offers to send on.
 *
 * What the user writes in the box below is their own and goes out over their own radio.
 */
import { useMemo, useRef } from 'react';
import { Hash } from 'lucide-react';

import { useT } from '../../i18n';
import { useViewpoint } from '../../stores/viewpointStore';
import type { Message } from '../../types';
import { errorText } from '../../utils/localizedError';
import { nameListed } from '../../utils/meshNames';
import type { ViewpointMessage } from '../../utils/viewpointChat';
import { MessageInput, type MessageInputHandle } from '../MessageInput';
import { Button } from '../ui/button';
import { useConfirm } from '../ui/confirm-dialog';
import { Loading } from '../ui/loading';
import { PageHeader, PageShell } from '../ui/page';
import { useViewpointMessages } from './useViewpointMessages';
import { startOfReply } from './viewpointActions';
import { ViewpointMessageRow } from './ViewpointMessageRow';

export interface ViewpointChatProps {
  channelKey: string;
  channelName: string;
  blockedNames?: string[];
  /** The filters of the regular chat; they go by what the server found in our own messages. */
  hidesOwn: (message: Message) => boolean;
  /** What the regular chat has loaded: a new one there is a reason to look again here. */
  ownMessages: Message[];
  radioName?: string;
  radioConnected: boolean;
  smaz: boolean;
  onSend: (text: string, smaz?: boolean) => Promise<void>;
}

export function ViewpointChat({
  channelKey,
  channelName,
  blockedNames,
  hidesOwn,
  ownMessages,
  radioName,
  radioConnected,
  smaz,
  onSend,
}: ViewpointChatProps) {
  const t = useT();
  const { actions, ownRadio } = useViewpoint();
  const { messages, loaded, more, filling, error, loadingOlder, loadOlder } = useViewpointMessages(
    { channel: channelKey },
    ownMessages.reduce((newest, { id }) => Math.max(newest, id), 0)
  );
  const box = useRef<MessageInputHandle>(null);
  const shown = useMemo(
    () =>
      messages
        .filter(({ sender, own }) => !nameListed(blockedNames, sender) && !(own && hidesOwn(own)))
        .reverse(),
    [messages, blockedNames, hidesOwn]
  );

  return (
    <PageShell>
      <PageHeader icon={Hash} title={channelName} />
      {/* Turned around, so the list starts at the bottom and stays there. */}
      <div className="flex min-h-0 flex-1 flex-col-reverse overflow-y-auto">
        <div className="mb-auto">
          {more && (
            <div className="px-3 pt-3">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={loadingOlder}
                onClick={loadOlder}
              >
                {t('viewpoint_chat_older')}
              </Button>
            </div>
          )}
          {!loaded && error == null && <Loading />}
          {error != null && (
            <p className="px-3 py-2 text-xs text-destructive" role="alert">
              {errorText(error, t)}
            </p>
          )}
          {loaded && shown.length === 0 && (
            <p className="px-3 py-6 text-center text-sm text-muted-foreground">
              {t('viewpoint_chat_empty')}
            </p>
          )}
          <ul aria-label={t('viewpoint_chat_messages')}>
            {shown.map((message) => (
              <ViewpointMessageRow key={message.key} message={message}>
                {actions.reply && message.sender !== null && (
                  <ReplyButton
                    message={message}
                    onStart={(text) => box.current?.appendText(text)}
                  />
                )}
              </ViewpointMessageRow>
            ))}
          </ul>
          {filling && (
            <p className="px-3 py-2 text-xs text-muted-foreground" role="status">
              {t('viewpoint_chat_filling')}
            </p>
          )}
        </div>
      </div>
      <p className="border-t border-border px-3 pt-2 text-xs text-muted-foreground">
        {t(ownRadio ? 'viewpoint_chat_note' : 'viewpoint_chat_note_observer')}
      </p>
      <MessageInput
        key={channelKey}
        ref={box}
        onSend={onSend}
        disabled={!radioConnected}
        conversationType="channel"
        senderName={radioName}
        smaz={smaz}
        placeholder={
          radioConnected
            ? t('chat_message_placeholder', { name: channelName })
            : t('chat_radio_not_connected_placeholder')
        }
      />
    </PageShell>
  );
}

function ReplyButton({
  message,
  onStart,
}: {
  message: ViewpointMessage;
  onStart: (text: string) => void;
}) {
  const t = useT();
  const confirm = useConfirm();
  const reply = async () => {
    const text = await startOfReply(message, confirm, t);
    if (text !== null) onStart(text);
  };
  return (
    <Button type="button" size="xs" variant="ghost" onClick={() => void reply()}>
      {t('viewpoint_reply')}
    </Button>
  );
}
