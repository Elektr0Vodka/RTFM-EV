/**
 * What a user may do on purpose with something only an observer heard. All of it is here,
 * each kind in its own function: off until its switch on the LAN Observers page is on,
 * and it asks once more, saying what leaves the viewpoint. Nothing calls these by itself.
 *
 * A LAN item goes into no other function of the app that sends or writes. A new kind is
 * the owner's decision first; see "Viewpoints" in app/AGENTS.md.
 */
import { api } from '../../api';
import type { TFn } from '../../i18n';
import { buildReplyText } from '../../utils/replyText';
import { shownName } from '../../utils/meshNames';
import type { ViewpointMessage } from '../../utils/viewpointChat';
import type { ViewpointNode } from '../../utils/viewpointMesh';
import type { ConfirmOptions } from '../ui/confirm-dialog';

type Confirm = (options: ConfirmOptions) => Promise<boolean>;

/**
 * Make a contact of a node: its key, name and type. Without where it is, or anything else
 * an observer reported. Whether it was added.
 */
export async function addNodeAsContact(
  node: ViewpointNode,
  confirm: Confirm,
  t: TFn
): Promise<boolean> {
  const name = node.name ?? node.node_key.slice(0, 12);
  const agreed = await confirm({
    title: t('viewpoint_add_title', { name: shownName(name) }),
    description: t('viewpoint_add_confirm'),
    confirmLabel: t('viewpoint_add'),
  });
  if (!agreed) return false;
  await api.createContact(node.node_key, node.name ?? undefined, false, node.role);
  return true;
}

/**
 * The start of an answer, for the message box: only the name. What the other one wrote is
 * not repeated, and nothing is sent until the user presses Send. Null when they said no.
 */
export async function startOfReply(
  { sender, ownRadio }: ViewpointMessage,
  confirm: Confirm,
  t: TFn
): Promise<string | null> {
  if (sender === null) return null;
  if (!ownRadio) {
    const agreed = await confirm({
      title: t('viewpoint_reply_title', { name: shownName(sender) }),
      description: t('viewpoint_reply_confirm'),
      confirmLabel: t('viewpoint_reply'),
    });
    if (!agreed) return null;
  }
  return buildReplyText(sender, '', false);
}
