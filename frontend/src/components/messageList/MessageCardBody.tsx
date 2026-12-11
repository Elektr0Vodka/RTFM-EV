import { useMemo } from 'react';
import type { AnalyzerSite, Channel, Contact, Message } from '../../types';
import { TXT_TYPE_GROUP_DATA } from '../../types';
import { parseSenderFromText } from '../../utils/messageParser';
import { useRichPayloads } from '../../contexts/RichPayloadContext';
import { buildNameSet } from '../../lib/hashtagChannelState';
import { type TokenizeOptions } from '../../utils/chatEntities';
import { plainMessageText, resolveReplyQuote } from '../../utils/chatMarkup';
import { useChatMarkup } from '../../utils/chatMarkupPreference';
import { useT } from '../../i18n';
import {
  EMPTY_NAME_SET,
  type HashtagRenderCtx,
  type TokenDeps,
  renderGroupDataPlaceholder,
  renderMarkupText,
  renderMcoImg,
  renderMeshcoreOpenPayload,
  renderPlainLines,
  renderTeamPayload,
} from './messageContent';
import { ReplyQuote, replyAnchorOf } from './messageReply';

export interface MessageCardBodyProps {
  message: Message;
  channels: Channel[];
  contacts: Contact[];
  radioName?: string;
  parsePubkeys?: boolean;
  parseCoordinates?: boolean;
  linkifyUrls?: boolean;
  analyzerSites?: AnalyzerSite[];
}

/**
 * A message body for a narrow card outside the chat (MeshDeck): the same rich
 * payloads, reply quote, chat markup and entities as a chat row, without the
 * row's actions. #hashtags are styled, not clickable; a quote does not jump.
 */
export function MessageCardBody({
  message,
  channels,
  contacts,
  radioName,
  parsePubkeys = false,
  parseCoordinates = false,
  linkifyUrls = true,
  analyzerSites = [],
}: MessageCardBodyProps) {
  const t = useT();
  const { renderRichPayloads } = useRichPayloads();
  const renderChatMarkup = useChatMarkup();
  const followedNames = useMemo(() => buildNameSet(channels.map((c) => c.name)), [channels]);
  const hashtagCtx = useMemo<HashtagRenderCtx>(
    () => ({
      followedNames,
      registryNames: EMPTY_NAME_SET,
      addAriaLabel: (channel) => t('chat_hashtag_add_to_registry_aria', { channel }),
      titleFor: (state, channel) =>
        state === 'followed'
          ? t('chat_hashtag_followed_title', { channel })
          : state === 'known'
            ? t('chat_hashtag_known_title', { channel })
            : t('chat_hashtag_unknown_title', { channel }),
    }),
    [followedNames, t]
  );
  const entityOpts = useMemo<TokenizeOptions>(
    () => ({ parsePubkeys, parseCoordinates, linkifyUrls }),
    [parsePubkeys, parseCoordinates, linkifyUrls]
  );
  const tokenDeps = useMemo<TokenDeps>(
    () => ({ contacts, analyzerSites }),
    [contacts, analyzerSites]
  );
  const { sender, content } =
    message.type === 'PRIV'
      ? { sender: null, content: message.text }
      : parseSenderFromText(message.text);
  const richPayload = message.mcoimg
    ? renderMcoImg(message.mcoimg, t)
    : message.txt_type === TXT_TYPE_GROUP_DATA
      ? renderGroupDataPlaceholder(content, t)
      : (renderTeamPayload(content, message.sender_name || sender, null) ??
        (renderRichPayloads ? renderMeshcoreOpenPayload(content, radioName, hashtagCtx) : null));
  if (richPayload) return <>{richPayload}</>;
  if (!renderChatMarkup) {
    return <>{renderPlainLines(content, radioName, hashtagCtx, entityOpts, tokenDeps)}</>;
  }
  const quote = resolveReplyQuote(
    content,
    { id: message.id, time: message.received_at },
    [],
    replyAnchorOf(message)
  );
  return (
    <>
      {quote && (
        <ReplyQuote name={quote.name} text={plainMessageText(quote.text)} found={quote.found} />
      )}
      {renderMarkupText(quote ? quote.body : content, radioName, hashtagCtx, entityOpts, tokenDeps)}
    </>
  );
}
