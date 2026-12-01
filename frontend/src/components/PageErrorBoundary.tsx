import { Component, type ReactNode } from 'react';

import { useT } from '../i18n';
import { appReload } from '../utils/appReload';
import { Button } from './ui/button';

function PageFailed() {
  const t = useT();
  return (
    <div
      role="alert"
      className="flex h-full w-full flex-1 flex-col items-center justify-center gap-3 bg-background p-6 text-center"
    >
      <p className="text-sm font-medium text-foreground">{t('page_error_title')}</p>
      <p className="max-w-md text-sm text-muted-foreground">{t('page_error_body')}</p>
      <Button type="button" variant="outline" onClick={() => appReload.now()}>
        {t('page_error_reload')}
      </Button>
    </div>
  );
}

interface Props {
  /** Identifies the page shown; going to another one clears the error. */
  resetKey: string;
  children: ReactNode;
}

/**
 * Keeps the app up when one page fails. A tab that was open across a rebuild
 * asks for page files that no longer exist; without a boundary React takes the
 * whole app down with it. The reload is left to the reader, because it loses
 * text typed elsewhere, and a server that is down could not answer it.
 */
export class PageErrorBoundary extends Component<Props, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidUpdate(prev: Props) {
    if (this.state.failed && prev.resetKey !== this.props.resetKey) {
      this.setState({ failed: false });
    }
  }

  render() {
    return this.state.failed ? <PageFailed /> : this.props.children;
  }
}
