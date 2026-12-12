/**
 * Close the settings page, then navigate.
 *
 * Closing settings steps back in history, and the conversation router then
 * re-selects the conversation of the entry it lands on. Navigating right away
 * would lose to that, so wait for the step to arrive. When settings were
 * reached by back/forward nothing is popped: the timeout covers that case.
 */
export function closeSettingsThen(closeSettings: () => void, navigate: () => void): void {
  let done = false;
  const run = () => {
    if (done) return;
    done = true;
    window.removeEventListener('popstate', onPop);
    navigate();
  };
  const onPop = () => window.setTimeout(run, 0);
  window.addEventListener('popstate', onPop);
  window.setTimeout(run, 400);
  closeSettings();
}
