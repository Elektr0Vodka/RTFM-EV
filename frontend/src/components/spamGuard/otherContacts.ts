import {
  type Contact,
  CONTACT_TYPE_REPEATER,
  CONTACT_TYPE_ROOM,
  CONTACT_TYPE_SENSOR,
  type SpamGuardState,
} from '../../types';

/** A stored contact that is not on the list of trusted contacts, and why. */
export interface OtherContact {
  contact: Contact;
  /** `heard` is the one the user can change by making it a favorite. */
  reason: 'never' | 'trusted' | 'kind' | 'heard';
}

/** As the server searches (`_searchable` in `app/spam/detector.py`). */
const searchable = (name: string) => name.toLowerCase().replace(/[\s_-]+/g, ' ');

const NOT_A_PERSON = new Set([CONTACT_TYPE_REPEATER, CONTACT_TYPE_ROOM, CONTACT_TYPE_SENSOR]);

/**
 * The contacts a search finds besides the `listed` names, the ones that can be
 * made to count first. A favorite or pinned contact without another reason is
 * left out: it counts, and the server lists it as soon as it has noticed.
 */
export function otherContacts(
  contacts: readonly Contact[],
  query: string,
  listed: readonly string[],
  settings: Pick<
    SpamGuardState['settings'],
    'allow_senders' | 'deny_senders' | 'trust_allow_senders'
  >
): OtherContact[] {
  const needle = searchable(query).trim();
  if (!needle) return [];
  const names = new Set(listed);
  const never = new Set(settings.deny_senders);
  const trusted = new Set(settings.trust_allow_senders === false ? [] : settings.allow_senders);
  const reasonOf = (contact: Contact): OtherContact['reason'] | null => {
    const name = contact.name!;
    if (never.has(name)) return 'never';
    if (trusted.has(name)) return 'trusted';
    if (NOT_A_PERSON.has(contact.type)) return 'kind';
    return contact.favorite || contact.radio_policy === 'pinned' ? null : 'heard';
  };
  return contacts
    .flatMap((contact) => {
      const { name } = contact;
      if (!name || names.has(name) || !searchable(name).includes(needle)) return [];
      const reason = reasonOf(contact);
      return reason ? [{ contact, reason }] : [];
    })
    .sort(
      (a, b) =>
        Number(b.reason === 'heard') - Number(a.reason === 'heard') ||
        a.contact.name!.localeCompare(b.contact.name!)
    );
}
