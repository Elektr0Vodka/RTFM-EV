/**
 * Like setInterval, but paused while the page is hidden (`document.hidden`): a
 * background tab or a locked phone makes no requests and does no work. When the
 * page shows again, `fn` runs at once if a tick was missed while hidden, then the
 * interval resumes. Returns a function that stops it, for use as an effect
 * cleanup. Same behaviour as the polling hook on the Performance page.
 */
export function setVisibleInterval(fn: () => void, ms: number): () => void {
  let timer: ReturnType<typeof setInterval> | null = null;
  let lastRun = Date.now();
  const tick = () => {
    lastRun = Date.now();
    fn();
  };
  const start = () => {
    if (timer !== null) return;
    timer = setInterval(tick, ms);
  };
  const stop = () => {
    if (timer !== null) clearInterval(timer);
    timer = null;
  };
  const onVisibility = () => {
    if (document.hidden) {
      stop();
      return;
    }
    if (timer === null && Date.now() - lastRun >= ms) tick();
    start();
  };
  if (!document.hidden) start();
  document.addEventListener('visibilitychange', onVisibility);
  return () => {
    stop();
    document.removeEventListener('visibilitychange', onVisibility);
  };
}
