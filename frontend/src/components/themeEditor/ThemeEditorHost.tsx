import { Component, lazy, Suspense, useState, type ReactNode } from 'react';

import { useT } from '../../i18n';
import { closeThemeEditor, useThemeDraft } from '../../lib/themes/themeDraft';
import { appReload } from '../../utils/appReload';
import { toast } from '../ui/sonner';

const load = () =>
  lazy(() => import('./ThemeEditor').then((module) => ({ default: module.ThemeEditor })));

/** Shows nothing once the editor failed; without it React takes the whole app down. */
class EditorBoundary extends Component<
  { onFail: () => void; children: ReactNode },
  { failed: boolean }
> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch() {
    this.props.onFail();
  }

  render() {
    return this.state.failed ? null : this.props.children;
  }
}

/**
 * The theme editor beside the app; its code is loaded when it is opened. A tab that
 * was open across an update asks for a file that is gone: then the page goes back to
 * the chosen theme, and what was changed waits in the list.
 */
export function ThemeEditorHost() {
  const t = useT();
  const { open, draft } = useThemeDraft();
  const [ThemeEditor, setThemeEditor] = useState(load);
  if (!open || !draft) return null;

  const failed = () => {
    closeThemeEditor();
    // A lazy component keeps its failure: another one can try again.
    setThemeEditor(load());
    toast.error(t('theme_editor_load_failed'), {
      description: t('theme_editor_load_failed_body'),
      duration: 15_000,
      action: { label: t('page_error_reload'), onClick: () => appReload.now() },
    });
  };
  return (
    <EditorBoundary onFail={failed}>
      <Suspense fallback={null}>
        <ThemeEditor draft={draft} />
      </Suspense>
    </EditorBoundary>
  );
}
