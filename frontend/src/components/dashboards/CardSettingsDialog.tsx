import { useState } from 'react';
import { useT } from '../../i18n';
import { Button } from '../ui/button';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '../ui/dialog';
import type { CardDefinition } from './cardTypes';

interface CardSettingsDialogProps {
  def: CardDefinition;
  config: Record<string, unknown>;
  onApply: (config: Record<string, unknown>) => void;
  onClose: () => void;
}

/** A card's own settings editor; Apply changes the draft, Done saves the dashboard. */
export function CardSettingsDialog({ def, config, onApply, onClose }: CardSettingsDialogProps) {
  const t = useT();
  const [draft, setDraft] = useState(config);
  const Settings = def.Settings;
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('dashboards_settings_title', { title: t(def.titleKey) })}</DialogTitle>
        </DialogHeader>
        {Settings && <Settings config={draft} onChange={setDraft} />}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            {t('dashboards_cancel')}
          </Button>
          <Button type="button" onClick={() => onApply(draft)}>
            {t('dashboards_apply')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
