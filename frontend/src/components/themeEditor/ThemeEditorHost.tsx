import { lazy, Suspense } from 'react';

import { useThemeDraft } from '../../lib/themes/themeDraft';

const ThemeEditor = lazy(() =>
  import('./ThemeEditor').then((module) => ({ default: module.ThemeEditor }))
);

/** The theme editor beside the app; its code is loaded when it is opened. */
export function ThemeEditorHost() {
  const { open, draft } = useThemeDraft();
  return <Suspense fallback={null}>{open && draft && <ThemeEditor draft={draft} />}</Suspense>;
}
