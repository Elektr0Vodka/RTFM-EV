/** Link walk over the Node Map: opened from a node popup or `#map/walk/<key>`. */
import { useT } from '../../i18n';
import type { Contact, RadioConfig } from '../../types';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '../ui/dialog';
import { LinkWalkView } from './LinkWalkView';

interface Props {
  node: string;
  onNode: (publicKey: string) => void;
  onClose: () => void;
  config: RadioConfig | null;
  contacts: Contact[];
}

export function LinkWalkDialog({ node, onNode, onClose, config, contacts }: Props) {
  const t = useT();
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        size="full"
        className="content-start p-4 sm:p-6"
        // Keep the phone keyboard down: do not focus the search box on open.
        onOpenAutoFocus={(e) => e.preventDefault()}
        container={
          document.fullscreenElement instanceof HTMLElement ? document.fullscreenElement : null
        }
      >
        <DialogHeader>
          <DialogTitle>{t('mesh_health_tab_link_walk')}</DialogTitle>
          <DialogDescription>{t('link_walk_dialog_desc')}</DialogDescription>
        </DialogHeader>
        <LinkWalkView node={node} onNode={onNode} config={config} contacts={contacts} />
      </DialogContent>
    </Dialog>
  );
}
