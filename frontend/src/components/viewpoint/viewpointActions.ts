/**
 * What a user may do on purpose with something only an observer heard. All of it is here,
 * each kind in its own function: off until its switch on the LAN Observers page is on,
 * and it asks once more, saying what leaves the viewpoint. Nothing calls these by itself.
 *
 * A LAN item goes into no other function of the app that sends or writes. A new kind is
 * the owner's decision first; it is then listed in LAN_ACTIONS of
 * tests/test_outbound_paths.py. See "Actions" under LAN observers in app/AGENTS.md.
 */
import { api } from '../../api';
import type { TFn } from '../../i18n';
import { currentActions } from '../../stores/viewpointStore';
import { LocalizedError } from '../../utils/localizedError';
import { shownName } from '../../utils/meshNames';
import { buildReplyText } from '../../utils/replyText';
import type { ViewpointMessage } from '../../utils/viewpointChat';
import type { ViewpointNode } from '../../utils/viewpointMesh';
import type { ConfirmOptions } from '../ui/confirm-dialog';

type Confirm = (options: ConfirmOptions) => Promise<boolean>;

/**
 * Make a contact of a node: its key, name and type. Without where it is, or anything else
 * an observer reported. The name as it is shown. Whether it was added; the server refuses
 * while the switch is off, and changes no contact that is there already.
 */
export async function addNodeAsContact(
  node: ViewpointNode,
  confirm: Confirm,
  t: TFn
): Promise<boolean> {
  const name = shownName(node.name);
  const agreed = await confirm({
    title: t('viewpoint_add_title', { name: name || node.node_key.slice(0, 12) }),
    description: t('viewpoint_add_confirm'),
    confirmLabel: t('viewpoint_add'),
    careful: true,
  });
  if (!agreed) return false;
  await api.addLanContact({ public_key: node.node_key, name: name || null, type: node.role });
  return true;
}

/** Line breaks, and what else is no part of a name but can be put in one. */
const CONTROL = /[\p{Cc}\u2028\u2029]/u;

/**
 * The name of a sender for the message box, as it is shown. The sender chose it, up to 49
 * characters, so it is a piece of text of theirs. Null without one, and for one with line
 * breaks or control characters: those cannot be answered.
 */
export function nameForReply(sender: string | null): string | null {
  return sender === null || CONTROL.test(sender) ? null : shownName(sender) || null;
}

/**
 * The start of an answer, for the message box: only the name, exactly as the question shows
 * it. What the other one wrote is not repeated, and nothing is sent until the user presses
 * Send. Null when they said no. The switch is read again first: the message goes out like
 * any other, so the server cannot refuse it.
 */
export async function startOfReply(
  { sender, ownRadio }: ViewpointMessage,
  confirm: Confirm,
  t: TFn
): Promise<string | null> {
  const name = nameForReply(sender);
  if (name === null) return null;
  if (!(await currentActions()).reply) {
    throw new LocalizedError('viewpoint_action_off', 'Replying is turned off');
  }
  const text = buildReplyText(name, '', false);
  if (!ownRadio) {
    const agreed = await confirm({
      title: t('viewpoint_reply_title', { name }),
      description: t('viewpoint_reply_confirm', { text: text.trim() }),
      confirmLabel: t('viewpoint_reply'),
      careful: true,
    });
    if (!agreed) return null;
  }
  return text;
}
