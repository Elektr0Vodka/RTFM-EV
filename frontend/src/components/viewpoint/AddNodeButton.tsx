import { useState } from 'react';

import { useT } from '../../i18n';
import { useViewpoint } from '../../stores/viewpointStore';
import { errorText } from '../../utils/localizedError';
import type { ViewpointNode } from '../../utils/viewpointMesh';
import { Button } from '../ui/button';
import { useConfirm } from '../ui/confirm-dialog';
import { toast } from '../ui/sonner';
import { addNodeAsContact } from './viewpointActions';

/** "Add as contact" for a node that is not in our own data, when the user allows it. */
export function AddNodeButton({ node }: { node: ViewpointNode }) {
  const { actions } = useViewpoint();
  return actions.addContacts && !node.own ? <Offered node={node} /> : null;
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
      toast.error(t('viewpoint_add_failed'), { description: errorText(error, t) });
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
