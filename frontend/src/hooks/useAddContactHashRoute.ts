import { useEffect, useRef } from 'react';
import {
  clearAddContactHash,
  isAddContactHash,
  parseHashAddContact,
  type AddContactHashRequest,
} from '../utils/urlHash';

/**
 * Watch for an `#add-contact?pubkey=<64 hex>&name=<text>` link, on load and
 * when the hash changes in an open tab. The hash is cleared straight away, so
 * a reload does not open the form again. A valid link is handed to
 * `onRequest`, which only pre-fills the New contact form: nothing here creates
 * a contact. A link without a valid key goes to `onInvalid`.
 */
export function useAddContactHashRoute(
  onRequest: (request: AddContactHashRequest) => void,
  onInvalid?: () => void
): void {
  const onRequestRef = useRef(onRequest);
  const onInvalidRef = useRef(onInvalid);
  onRequestRef.current = onRequest;
  onInvalidRef.current = onInvalid;

  useEffect(() => {
    const consume = () => {
      if (!isAddContactHash()) return;
      const request = parseHashAddContact();
      clearAddContactHash();
      if (request) {
        onRequestRef.current(request);
      } else {
        onInvalidRef.current?.();
      }
    };
    consume();
    window.addEventListener('hashchange', consume);
    return () => window.removeEventListener('hashchange', consume);
  }, []);
}
