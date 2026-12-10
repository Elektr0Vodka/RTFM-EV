import type { TFn } from '../i18n';
import type { RepeaterLoginResponse } from '../types';

export type ServerLoginMethod = 'password' | 'blank';

export type ServerLoginAttemptState =
  | {
      method: ServerLoginMethod;
      outcome: 'confirmed';
      summary: string;
      details: string | null;
      heardBack: true;
      at: number;
    }
  | {
      method: ServerLoginMethod;
      outcome: 'not_confirmed';
      summary: string;
      details: string | null;
      heardBack: boolean;
      at: number;
    }
  | {
      method: ServerLoginMethod;
      outcome: 'request_failed';
      summary: string;
      details: string | null;
      heardBack: false;
      at: number;
    };

/** Which kind of node is being logged in to. */
export type ServerLoginTarget = 'repeater' | 'room';

function getServerLoginMethodLabel(t: TFn, method: ServerLoginMethod): string {
  return t(
    method === 'password' ? 'login_attempt_method_password' : 'login_attempt_method_existing'
  );
}

export function getServerLoginAttemptTone(
  attempt: ServerLoginAttemptState | null
): 'success' | 'warning' | 'destructive' | 'muted' {
  if (!attempt) return 'muted';
  if (attempt.outcome === 'confirmed') return 'success';
  if (attempt.outcome === 'not_confirmed') return 'warning';
  return 'destructive';
}

export function buildServerLoginAttemptFromResponse(
  t: TFn,
  method: ServerLoginMethod,
  result: RepeaterLoginResponse,
  target: ServerLoginTarget
): ServerLoginAttemptState {
  const methodLabel = getServerLoginMethodLabel(t, method);
  const at = Date.now();

  if (result.authenticated) {
    return {
      method,
      outcome: 'confirmed',
      summary: t(`login_attempt_confirmed_${target}`),
      details: null,
      heardBack: true,
      at,
    };
  }

  if (result.status === 'timeout') {
    return {
      method,
      outcome: 'not_confirmed',
      summary: t('login_attempt_unconfirmed_summary'),
      details: result.message ?? t(`login_attempt_no_reply_${target}`, { method: methodLabel }),
      heardBack: false,
      at,
    };
  }

  return {
    method,
    outcome: 'not_confirmed',
    summary: t('login_attempt_not_confirmed_summary'),
    details: result.message ?? t(`login_attempt_refused_${target}`, { method: methodLabel }),
    heardBack: true,
    at,
  };
}

/**
 * A request that needs a login came back with an answer, so the login held even
 * though its confirmation was never heard.
 */
export function buildServerLoginAttemptFromAction(
  t: TFn,
  prior: ServerLoginAttemptState
): ServerLoginAttemptState {
  return {
    method: prior.method,
    outcome: 'confirmed',
    summary: t('login_attempt_confirmed_later'),
    details: null,
    heardBack: true,
    at: Date.now(),
  };
}

export function buildServerLoginAttemptFromError(
  t: TFn,
  method: ServerLoginMethod,
  message: string,
  target: ServerLoginTarget
): ServerLoginAttemptState {
  return {
    method,
    outcome: 'request_failed',
    summary: t('login_attempt_send_failed_summary'),
    details: t(`login_attempt_never_acked_${target}`, {
      method: getServerLoginMethodLabel(t, method),
      message,
    }),
    heardBack: false,
    at: Date.now(),
  };
}
