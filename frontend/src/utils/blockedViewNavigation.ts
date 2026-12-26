/**
 * Ask the Contact Manager to open on its Blocked view. Like the Spam Guard tab
 * request: the page is one route (`#contacts`), so the caller asks and then
 * navigates; `ContactsView` takes it when it mounts, or right away when open.
 */
export const BLOCKED_VIEW_EVENT = 'rtfm-blocked-contacts-view';

let pending = false;

export function requestBlockedView(): void {
  pending = true;
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(BLOCKED_VIEW_EVENT));
}

/** Whether the view was asked for, once. */
export function takeBlockedViewRequest(): boolean {
  const asked = pending;
  pending = false;
  return asked;
}
