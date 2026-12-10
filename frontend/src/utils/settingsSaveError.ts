// A failed app-settings save is reported once. useAppSettings shows the toast,
// unless the caller that caught the rejection reports it itself (its own toast
// or an inline error) and says so with markSettingsSaveErrorHandled.
const handled = new WeakSet<object>();

/** Call at the top of a catch that tells the user about the failed save. */
export function markSettingsSaveErrorHandled(err: unknown): void {
  if (typeof err === 'object' && err !== null) handled.add(err);
}

/** Runs `report` after the callers' catch blocks, if none of them claimed `err`. */
export function reportIfUnhandled(err: unknown, report: () => void): void {
  setTimeout(() => {
    if (typeof err === 'object' && err !== null && handled.has(err)) return;
    report();
  }, 0);
}
