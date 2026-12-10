import {
  useState,
  useCallback,
  useImperativeHandle,
  forwardRef,
  useRef,
  useEffect,
  useMemo,
  type ChangeEvent,
  type FormEvent,
  type KeyboardEvent,
} from 'react';
import { ImagePlus, Smile } from 'lucide-react';
import { Button } from './ui/button';
import { EmojiPicker } from './EmojiPicker';
import { PictureSendDialog } from './PictureSendDialog';
import { toast } from './ui/sonner';
import { cn } from '@/lib/utils';
import {
  getTextReplaceEnabled,
  getTextReplaceMapJson,
  applyTextReplacements,
} from '../utils/textReplace';
import { useT } from '../i18n';
import { BUDDY_ANCHORS } from '../buddy/buddyAnchors';

// MeshCore message size limits (empirically determined from LoRa packet constraints)
// Direct delivery allows ~156 bytes; multi-hop requires buffer for path growth.
// Channels include "sender: " prefix in the encrypted payload.
// All limits are in bytes (UTF-8), not characters, since LoRa packets are byte-constrained.
const DM_HARD_LIMIT = 156; // Max bytes for direct delivery
const DM_WARNING_THRESHOLD = 140; // Conservative for multi-hop
const CHANNEL_HARD_LIMIT = 156; // Base byte limit before sender overhead
const CHANNEL_WARNING_THRESHOLD = 120; // Conservative for multi-hop
// Largest "sender: text" that fits 9 AES blocks (4-byte timestamp + 1 flag byte
// + 139 = 144). One byte more adds a 10th block, and the companion only forwards
// a heard packet to us as an RX-log frame when it fits 176 bytes, so repeats of
// the message are dropped past ~4 path bytes (region-scoped) or ~8 (unscoped).
const CHANNEL_RX_LOG_COMPOSED_LIMIT = 139;

const textEncoder = new TextEncoder();
const RADIO_NO_RESPONSE_SNIPPET = 'no response was heard back';

/** Get UTF-8 byte length of a string (LoRa packets are byte-constrained, not character-constrained). */
function byteLen(s: string): number {
  return textEncoder.encode(s).length;
}

interface MessageInputProps {
  onSend: (text: string) => Promise<void>;
  /** Asked before sending; false keeps the text and sends nothing. */
  confirmSend?: (text: string) => boolean | Promise<boolean>;
  disabled: boolean;
  placeholder?: string;
  /** Conversation type for character limit calculation */
  conversationType?: 'contact' | 'channel' | 'raw';
  /** Sender name (radio name) for channel message limit calculation */
  senderName?: string;
  /** Send an MCOimg v3 picture (base64 body). Shows the Picture button when set. */
  onSendPicture?: (bodyB64: string) => Promise<void>;
}

type LimitState = 'normal' | 'warning' | 'danger' | 'error';

export interface MessageInputHandle {
  appendText: (text: string) => void;
  /** Replace what is in the box. */
  setText?: (text: string) => void;
  focus: () => void;
}

export const MessageInput = forwardRef<MessageInputHandle, MessageInputProps>(function MessageInput(
  { onSend, confirmSend, disabled, placeholder, conversationType, senderName, onSendPicture },
  ref
) {
  const t = useT();
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [pictureOpen, setPictureOpen] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  // Set when a send starts; the cursor goes back to the box once it ends.
  const refocusAfterSendRef = useRef(false);
  const emojiRef = useRef<HTMLDivElement>(null);
  const pickerRef = useRef<HTMLDivElement>(null);

  /** Resize textarea to fit content, clamped between 1 row and ~6 rows. */
  const autoResize = useCallback(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    // Clamp: min 40px (≈1 row), max 160px (≈6 rows)
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
  }, []);

  useImperativeHandle(ref, () => ({
    appendText: (appendedText: string) => {
      setText((prev) => prev + appendedText);
      textareaRef.current?.focus();
    },
    setText: (replacement: string) => {
      setText(replacement);
      textareaRef.current?.focus();
    },
    focus: () => {
      textareaRef.current?.focus();
    },
  }));

  // Put the cursor back in the box when a send ends, sent or failed, so the next
  // message can be typed straight away (the Send button takes focus when clicked).
  // Runs after the commit that clears `sending`, so the box is usable again.
  useEffect(() => {
    if (sending || !refocusAfterSendRef.current) return;
    refocusAfterSendRef.current = false;
    textareaRef.current?.focus();
  }, [sending]);

  // Re-measure height whenever text changes (covers programmatic updates like appendText)
  useEffect(() => {
    autoResize();
  }, [text, autoResize]);

  // Close the emoji picker on outside click or Escape (matches HeaderLanguageMenu).
  useEffect(() => {
    if (!emojiOpen) return;
    const handlePointer = (e: MouseEvent) => {
      if (emojiRef.current && !emojiRef.current.contains(e.target as Node)) {
        setEmojiOpen(false);
      }
    };
    const handleKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') setEmojiOpen(false);
    };
    document.addEventListener('mousedown', handlePointer);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handlePointer);
      document.removeEventListener('keydown', handleKey);
    };
  }, [emojiOpen]);

  // Insert an emoji at the current caret position, preserving surrounding text
  // and advancing the caret to just after the inserted glyph.
  const insertEmoji = useCallback((emoji: string) => {
    const el = textareaRef.current;
    setText((prev) => {
      const start = el?.selectionStart ?? prev.length;
      const end = el?.selectionEnd ?? prev.length;
      const next = prev.slice(0, start) + emoji + prev.slice(end);
      const caret = start + emoji.length;
      // Restore caret after React flushes the new value
      requestAnimationFrame(() => {
        el?.focus();
        el?.setSelectionRange(caret, caret);
      });
      return next;
    });
  }, []);

  // Calculate character limits based on conversation type
  const limits = useMemo(() => {
    if (conversationType === 'contact') {
      return {
        warningAt: DM_WARNING_THRESHOLD,
        dangerAt: DM_HARD_LIMIT, // Same as hard limit for DMs (no intermediate red zone)
        dangerMessageKey: 'chat_may_impact_hop_delivery' as const,
        hardLimit: DM_HARD_LIMIT,
      };
    } else if (conversationType === 'channel') {
      // Channel hard limit = 156 bytes - senderName bytes - 2 (for ": " separator)
      const nameByteLen = senderName ? byteLen(senderName) : 10;
      const hardLimit = Math.max(1, CHANNEL_HARD_LIMIT - nameByteLen - 2);
      return {
        warningAt: CHANNEL_WARNING_THRESHOLD,
        dangerAt: Math.max(1, CHANNEL_RX_LOG_COMPOSED_LIMIT + 1 - nameByteLen - 2),
        dangerMessageKey: 'chat_repeats_may_not_show' as const,
        hardLimit,
      };
    }
    return null; // Raw/other - no limits
  }, [conversationType, senderName]);

  // UTF-8 byte length of the current text (LoRa packets are byte-constrained)
  // Counted on what is sent: leading and trailing whitespace is trimmed off.
  const textByteLen = useMemo(() => byteLen(text.trim()), [text]);

  // Determine current limit state
  const { limitState, warningMessage } = useMemo((): {
    limitState: LimitState;
    warningMessage: string | null;
  } => {
    if (!limits) return { limitState: 'normal', warningMessage: null };

    if (textByteLen > limits.hardLimit) {
      return { limitState: 'error', warningMessage: t('chat_too_long_to_send') };
    }
    if (textByteLen >= limits.dangerAt) {
      return { limitState: 'danger', warningMessage: t(limits.dangerMessageKey) };
    }
    if (textByteLen >= limits.warningAt) {
      return { limitState: 'warning', warningMessage: t('chat_may_impact_hop_delivery') };
    }
    return { limitState: 'normal', warningMessage: null };
  }, [textByteLen, limits, t]);

  const remaining = limits ? limits.hardLimit - textByteLen : 0;
  // Over the limit the radio does not send the text as typed: it cuts a channel
  // message short (the stored copy then no longer matches what went on air, so
  // its echo is not recognised) and refuses a DM. Nothing is sent in that case.
  const overHardLimit = limits !== null && textByteLen > limits.hardLimit;

  const handleSubmit = useCallback(
    async (e: FormEvent) => {
      e.preventDefault();
      // Never send from inside the emoji picker: Enter in its search box (e.g.
      // with no results, or while loading) triggers implicit form submission.
      if (pickerRef.current?.contains(document.activeElement)) return;
      const trimmed = text.trim();
      if (!trimmed || sending || disabled || overHardLimit) return;
      // Declined: nothing is sent and the text stays in the box.
      if (confirmSend) {
        // Only wait when there is a question, so a plain message goes at once.
        const ok = confirmSend(trimmed);
        if (ok !== true && !(await ok)) return;
      }

      refocusAfterSendRef.current = true;
      setSending(true);
      try {
        await onSend(trimmed);
        setText('');
      } catch (err) {
        console.error('Failed to send message:', err);
        const description = err instanceof Error ? err.message : t('error_check_radio_connection');
        const isRadioNoResponse =
          err instanceof Error && err.message.toLowerCase().includes(RADIO_NO_RESPONSE_SNIPPET);
        toast.error(
          isRadioNoResponse ? t('toast_radio_no_confirm_send') : t('toast_failed_send_message'),
          { description }
        );
        return;
      } finally {
        setSending(false);
      }
    },
    [text, sending, disabled, overHardLimit, onSend, confirmSend, t]
  );

  const handleChange = useCallback((e: ChangeEvent<HTMLTextAreaElement>) => {
    const input = e.target;
    const raw = input.value;
    // Skip replacement during IME / dead-key composition to avoid garbling interim input
    if (!e.nativeEvent || (e.nativeEvent as InputEvent).isComposing) {
      setText(raw);
      return;
    }
    if (getTextReplaceEnabled()) {
      const result = applyTextReplacements(
        raw,
        input.selectionStart ?? raw.length,
        getTextReplaceMapJson()
      );
      if (result) {
        setText(result.text);
        // Schedule cursor restore after React flushes the new value
        const pos = result.cursor;
        requestAnimationFrame(() => input.setSelectionRange(pos, pos));
        return;
      }
    }
    setText(raw);
  }, []);

  const handleKeyDown = useCallback(
    (e: KeyboardEvent<HTMLTextAreaElement>) => {
      // Enter while an IME composition is open confirms the candidate; it must not send.
      if (e.nativeEvent.isComposing) {
        return;
      }
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        handleSubmit(e as unknown as FormEvent);
      }
      // Shift+Enter falls through naturally and inserts a newline
    },
    [handleSubmit]
  );

  const canSubmit = text.trim().length > 0 && !overHardLimit;

  // Show counter for messages (not raw).
  // Desktop: always visible. Mobile: only show count after 100 bytes (an emoji
  // takes 4, so a character count would show it too late).
  const showCharCounter = limits !== null;
  const showMobileCounterValue = textByteLen > 100;

  return (
    <form
      className="message-input-shell px-4 py-2.5 border-t border-border flex flex-col gap-1"
      data-buddy-anchor={BUDDY_ANCHORS.composer}
      onSubmit={handleSubmit}
      autoComplete="off"
    >
      <div className="flex gap-2 items-end">
        <div ref={emojiRef} className="relative flex-1 min-w-0">
          <textarea
            ref={textareaRef}
            name="chat-message-input"
            aria-label={placeholder || t('a11y_type_message')}
            aria-invalid={overHardLimit}
            data-lpignore="true"
            data-1p-ignore="true"
            data-bwignore="true"
            rows={1}
            value={text}
            onChange={handleChange}
            onKeyDown={handleKeyDown}
            placeholder={placeholder || t('chat_placeholder_type_message')}
            // Read-only, not disabled, while sending: a disabled box loses focus
            // (and closes a phone's keyboard), a read-only one keeps it.
            disabled={disabled}
            readOnly={sending}
            aria-busy={sending}
            className={cn(
              'w-full resize-none overflow-y-auto',
              'rounded-md border border-input bg-background pl-3 pr-11 py-2 text-base ring-offset-background',
              'placeholder:text-muted-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2',
              'disabled:cursor-not-allowed disabled:opacity-50 read-only:opacity-50 md:text-sm'
            )}
            style={{ minHeight: '40px', maxHeight: '160px' }}
          />
          <button
            type="button"
            onClick={() => setEmojiOpen((v) => !v)}
            disabled={disabled || sending}
            aria-haspopup="dialog"
            aria-expanded={emojiOpen}
            aria-label={t('chat_emoji_picker')}
            title={t('chat_emoji_picker')}
            className={cn(
              'absolute bottom-1.5 right-1.5 flex h-7 w-7 items-center justify-center rounded-md',
              'text-muted-foreground hover:text-foreground hover:bg-accent/50 transition-colors',
              'focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring',
              'disabled:cursor-not-allowed disabled:opacity-50'
            )}
          >
            <Smile className="h-5 w-5" aria-hidden="true" />
          </button>

          {emojiOpen && (
            <div
              ref={pickerRef}
              role="dialog"
              aria-label={t('chat_emoji_picker')}
              className="absolute bottom-full right-0 mb-2 z-50 overflow-hidden rounded-md border border-border bg-card shadow-lg"
            >
              <EmojiPicker onSelect={insertEmoji} />
            </div>
          )}
        </div>
        {onSendPicture && (
          <Button
            type="button"
            variant="outline"
            size="icon"
            className="shrink-0"
            disabled={disabled || sending}
            onClick={() => setPictureOpen(true)}
            aria-label={t('picture_send_button')}
            title={t('picture_send_button')}
          >
            <ImagePlus className="h-5 w-5" aria-hidden="true" />
          </Button>
        )}
        <Button type="submit" disabled={disabled || sending || !canSubmit} className="shrink-0">
          {sending ? t('common_sending') : t('common_send')}
        </Button>
      </div>
      {showCharCounter && (
        <>
          <div className="hidden sm:flex items-center justify-end gap-2 text-xs">
            <span
              className={cn(
                'tabular-nums',
                limitState === 'error' || limitState === 'danger'
                  ? 'text-destructive font-medium'
                  : limitState === 'warning'
                    ? 'text-warning'
                    : 'text-muted-foreground'
              )}
            >
              {textByteLen}/{limits!.hardLimit}
              {remaining < 0 && ` (${remaining})`}
            </span>
            {warningMessage && (
              <span className={cn(limitState === 'error' ? 'text-destructive' : 'text-warning')}>
                - {warningMessage}
              </span>
            )}
          </div>

          {(showMobileCounterValue || warningMessage) && (
            <div className="flex sm:hidden items-center justify-end gap-2 text-xs">
              {showMobileCounterValue && (
                <span
                  className={cn(
                    'tabular-nums',
                    limitState === 'error' || limitState === 'danger'
                      ? 'text-destructive font-medium'
                      : limitState === 'warning'
                        ? 'text-warning'
                        : 'text-muted-foreground'
                  )}
                >
                  {textByteLen}/{limits!.hardLimit}
                  {remaining < 0 && ` (${remaining})`}
                </span>
              )}
              {warningMessage && (
                <span className={cn(limitState === 'error' ? 'text-destructive' : 'text-warning')}>
                  - {warningMessage}
                </span>
              )}
            </div>
          )}
        </>
      )}
      {onSendPicture && pictureOpen && (
        <PictureSendDialog
          open
          target={conversationType === 'channel' ? 'channel' : 'dm'}
          senderName={senderName}
          onClose={() => setPictureOpen(false)}
          onSend={onSendPicture}
        />
      )}
    </form>
  );
});
