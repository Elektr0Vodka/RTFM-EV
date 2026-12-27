import { useEffect, useMemo, useRef } from 'react';

import type { Contact } from '../types';
import { blockedContactKeys } from '../utils/blockedContacts';
import { leaveBlockedFilter } from '../utils/blockedFilter';

const NO_STRINGS: string[] = [];

/**
 * When the last blocked contact is unblocked, end the "Blocked" filter, so a
 * later block does not switch a list over by itself. Mounted with the app shell
 * and not with a list: the phone drawer is closed while unblocking. Only the
 * change from "something" to "nothing" counts, so lists that are still loading
 * keep the choice.
 */
export function useLeaveBlockedFilter(
  contacts: Contact[],
  blockedKeys: string[] = NO_STRINGS,
  blockedNames: string[] = NO_STRINGS
): void {
  const count = useMemo(
    () => blockedContactKeys(contacts, blockedKeys, blockedNames).size,
    [contacts, blockedKeys, blockedNames]
  );
  const hadBlocked = useRef(false);
  useEffect(() => {
    if (hadBlocked.current && count === 0) leaveBlockedFilter();
    hadBlocked.current = count > 0;
  }, [count]);
}
