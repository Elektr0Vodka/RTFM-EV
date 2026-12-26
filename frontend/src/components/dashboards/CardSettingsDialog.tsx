import { useId, useState } from 'react';
import { useT } from '../../i18n';
import { Button } from '../ui/button';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '../ui/dialog';
import { Label } from '../ui/label';
import { Select } from '../ui/select';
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
  // Kept apart: a card's own editor rebuilds its config from what it knows.
  const [marks, setMarks] = useState(
    config.marks === 'show' || config.marks === 'hide' ? config.marks : ''
  );
  const marksId = useId();
  const apply = () => {
    if (!def.marks) return onApply(draft);
    const { marks: _old, ...rest } = draft;
    onApply(marks ? { ...rest, marks } : rest);
  };
  const Settings = def.Settings;
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('dashboards_settings_title', { title: t(def.titleKey) })}</DialogTitle>
        </DialogHeader>
        {Settings && <Settings config={draft} onChange={setDraft} />}
        {def.marks && (
          <div className="space-y-1">
            <Label htmlFor={marksId}>{t('dashboards_card_marks_label')}</Label>
            <Select
              id={marksId}
              fieldSize="sm"
              value={marks}
              onChange={(e) => setMarks(e.target.value)}
            >
              <option value="">{t('dashboards_card_marks_graph')}</option>
              <option value="show">{t('dashboards_card_marks_show')}</option>
              <option value="hide">{t('dashboards_card_marks_hide')}</option>
            </Select>
          </div>
        )}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            {t('common_cancel')}
          </Button>
          <Button type="button" onClick={apply}>
            {t('dashboards_apply')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
