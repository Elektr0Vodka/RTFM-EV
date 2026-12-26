/**
 * The saved cockpits on the server changed (this browser or another one saved
 * or deleted one): whoever shows the list reads it again. The WebSocket
 * handler dispatches it on the window; it carries nothing.
 */
export const MADE_COCKPITS_STALE_EVENT = 'rtfm-made-cockpits-stale';
