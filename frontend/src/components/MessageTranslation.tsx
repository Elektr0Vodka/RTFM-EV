import { useCallback, useState } from 'react';
import { Languages, Loader2, X } from 'lucide-react';

import { api, ApiError } from '../api';
import { useT } from '../i18n';
import type { MessageTranslation } from '../types';

type TranslationError = 'unreachable' | 'unconfigured' | 'no_text' | 'failed';

export type TranslationState =
  | { status: 'loading' }
  | { status: 'done'; result: MessageTranslation }
  | { status: 'error'; error: TranslationError };

const ERROR_KEYS: Record<TranslationError, string> = {
  unreachable: 'chat_translate_error_unreachable',
  unconfigured: 'chat_translate_error_unconfigured',
  no_text: 'chat_translate_error_no_text',
  failed: 'chat_translate_error_failed',
};

function errorKind(err: unknown): TranslationError {
  if (err instanceof ApiError) {
    if (err.status === 502) return 'unreachable';
    if (err.status === 409) return 'unconfigured';
    if (err.status === 422) return 'no_text';
  }
  return 'failed';
}

/**
 * Translate state for the messages of one list, keyed by message id. Only the
 * messages the user asked about are translated; the server caches each answer
 * per (message, language, model), so asking again is cheap.
 */
export function useMessageTranslations(target: string) {
  const [states, setStates] = useState<Record<number, TranslationState>>({});

  const translate = useCallback(
    (messageId: number) => {
      setStates((prev) => ({ ...prev, [messageId]: { status: 'loading' } }));
      api
        .translateMessage(messageId, target)
        .then((result) =>
          setStates((prev) =>
            messageId in prev ? { ...prev, [messageId]: { status: 'done', result } } : prev
          )
        )
        .catch((err: unknown) =>
          setStates((prev) =>
            messageId in prev
              ? { ...prev, [messageId]: { status: 'error', error: errorKind(err) } }
              : prev
          )
        );
    },
    [target]
  );

  const hide = useCallback((messageId: number) => {
    setStates((prev) => {
      if (!(messageId in prev)) return prev;
      const next = { ...prev };
      delete next[messageId];
      return next;
    });
  }, []);

  return { states, translate, hide };
}

/**
 * The machine translation under a message. The text is shown as plain text:
 * no markup, links or mentions, because it came from a model fed untrusted
 * mesh text.
 */
export function MessageTranslationBlock({
  state,
  onRetry,
  onHide,
}: {
  state: TranslationState;
  onRetry: () => void;
  onHide: () => void;
}) {
  const t = useT();
  return (
    <div
      className="mt-1 flex items-start gap-1.5 border-l-2 border-primary/40 pl-2 text-[0.8125rem]"
      data-testid="message-translation"
    >
      <Languages className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" aria-hidden="true" />
      <div className="min-w-0 flex-1">
        {state.status === 'loading' ? (
          <p className="flex items-center gap-1.5 text-muted-foreground" role="status">
            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            {t('chat_translate_loading')}
          </p>
        ) : state.status === 'error' ? (
          <p className="text-destructive" role="alert">
            {t(ERROR_KEYS[state.error])}{' '}
            <button
              type="button"
              className="rounded underline underline-offset-2 hover:text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
              onClick={onRetry}
            >
              {t('chat_translate_retry')}
            </button>
          </p>
        ) : state.result.same_language ? (
          <p className="text-muted-foreground">{t('chat_translate_same_language')}</p>
        ) : (
          <>
            <p className="wrap-break-word whitespace-pre-wrap text-foreground/90">
              {state.result.text}
            </p>
            <p className="text-[0.6875rem] text-muted-foreground">
              {t('chat_translate_note', { model: state.result.model })}
            </p>
          </>
        )}
      </div>
      <button
        type="button"
        className="shrink-0 rounded p-0.5 text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
        aria-label={t('chat_translate_hide_action')}
        title={t('chat_translate_hide_action')}
        onClick={onHide}
      >
        <X className="h-3.5 w-3.5" aria-hidden="true" />
      </button>
    </div>
  );
}
