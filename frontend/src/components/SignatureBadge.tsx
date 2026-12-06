import { ShieldCheck, ShieldQuestionMark } from 'lucide-react';

import { useT } from '../i18n';
import type { Message } from '../types';

/** Short fingerprint of a full public key: the first 8 bytes, as hex. */
export function keyFingerprint(key: string): string {
  return key.slice(0, 16).toLowerCase();
}

/**
 * Verified senders: MCMP v3 signature check of an incoming channel message.
 * Shown only for signed messages. A signature proves a key, not a name, so the
 * wording never says who sent it; "invalid" stays as muted as "unverifiable".
 */
export function SignatureBadge({
  status,
  signerKey,
}: {
  status: Message['signature_status'];
  signerKey: string | null | undefined;
}) {
  const t = useT();
  if (status !== 'valid' && status !== 'invalid' && status !== 'unverifiable') return null;
  const title =
    status === 'valid'
      ? t('chat_signature_valid_title', { key: keyFingerprint(signerKey ?? '') })
      : t(
          status === 'invalid'
            ? 'chat_signature_invalid_title'
            : 'chat_signature_unverifiable_title'
        );
  const Icon = status === 'valid' ? ShieldCheck : ShieldQuestionMark;
  return (
    <span
      className={`ml-1.5 inline-flex align-middle ${
        status === 'valid' ? 'text-status-connected' : 'text-muted-foreground'
      }`}
      title={title}
      aria-label={title}
      role="img"
      data-testid="signature-badge"
      data-status={status}
    >
      <Icon className="h-3 w-3" aria-hidden="true" />
    </span>
  );
}
