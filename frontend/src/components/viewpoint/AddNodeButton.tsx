import { useState } from 'react';

import { useT } from '../../i18n';
import { loadViewpoints, useViewpoint } from '../../stores/viewpointStore';
import { codedErrorText } from '../../utils/localizedError';
import type { ViewpointNode } from '../../utils/viewpointMesh';
import { Button } from '../ui/button';
import { useConfirm } from '../ui/confirm-dialog';
import { toast } from '../ui/sonner';
import { addNodeAsContact } from './viewpointActions';

/** Why the server said no. */
const REFUSED = {
  switched_off: 'viewpoint_action_off',
  already_contact: 'viewpoint_add_exists',
  own_radio: 'viewpoint_add_own',
};

/**
 * "Add as contact", when the user allows it. Never for one of `ours`, our contacts and our
 * own radio: through one observer those are in the list too, without a mark.
 */
export function AddNodeButton({ node, ours }: { node: ViewpointNode; ours: ReadonlySet<string> }) {
  const { actions } = useViewpoint();
  return actions.addContacts && !ours.has(node.node_key) ? <Offered node={node} /> : null;
}

function Offered({ node }: { node: ViewpointNode }) {
  const t = useT();
  const confirm = useConfirm();
  const [adding, setAdding] = useState(false);

  const add = async () => {
    setAdding(true);
    try {
      if (await addNodeAsContact(node, confirm, t)) toast.success(t('viewpoint_added'));
    } catch (error) {
      toast.error(t('viewpoint_add_failed'), { description: codedErrorText(error, t, REFUSED) });
      void loadViewpoints(); // turned off in another browser: the button goes
    } finally {
      setAdding(false);
    }
  };

  return (
    <Button type="button" size="xs" variant="outline" disabled={adding} onClick={() => void add()}>
      {t('viewpoint_add')}
    </Button>
  );
}
