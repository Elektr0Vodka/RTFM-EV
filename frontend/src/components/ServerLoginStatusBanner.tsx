import { Button } from './ui/button';
import type { ServerLoginAttemptState } from '../utils/serverLoginState';
import { getServerLoginAttemptTone } from '../utils/serverLoginState';
import { cn } from '../lib/utils';
import { useT } from '../i18n';

interface ServerLoginStatusBannerProps {
  attempt: ServerLoginAttemptState | null;
  loading: boolean;
  canRetryPassword: boolean;
  onRetryPassword: () => Promise<void> | void;
  onRetryBlank: () => Promise<void> | void;
  passwordRetryLabel?: string;
  blankRetryLabel?: string;
  showRetryActions?: boolean;
}

export function ServerLoginStatusBanner({
  attempt,
  loading,
  canRetryPassword,
  onRetryPassword,
  onRetryBlank,
  passwordRetryLabel,
  blankRetryLabel,
  showRetryActions = true,
}: ServerLoginStatusBannerProps) {
  const t = useT();
  if (attempt?.outcome === 'confirmed') {
    return null;
  }

  const tone = getServerLoginAttemptTone(attempt);
  const shouldShowActions = showRetryActions;
  const toneClassName =
    tone === 'success'
      ? 'border-success/30 bg-success/10 text-success'
      : tone === 'warning'
        ? 'border-warning/30 bg-warning/10 text-warning'
        : tone === 'destructive'
          ? 'border-destructive/30 bg-destructive/10 text-destructive'
          : 'border-border bg-muted/40 text-foreground';

  return (
    <div className={cn('rounded-md border px-4 py-3', toneClassName)}>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0 space-y-1">
          <p className="text-sm font-medium">{attempt?.summary ?? t('login_banner_no_attempt')}</p>
          {attempt?.details && <p className="text-xs opacity-90">{attempt.details}</p>}
        </div>
        {shouldShowActions ? (
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void onRetryPassword()}
              disabled={loading || !canRetryPassword}
            >
              {passwordRetryLabel ?? t('login_banner_retry_password')}
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void onRetryBlank()}
              disabled={loading}
            >
              {blankRetryLabel ?? t('repeater_retry_existing_access_login')}
            </Button>
          </div>
        ) : null}
      </div>
    </div>
  );
}
