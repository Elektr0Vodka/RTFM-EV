import { type RegistryChannel } from '../../lib/channelManager';
import { useT } from '../../i18n';
import { Button } from '../ui/button';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '../ui/dialog';
import { Input } from '../ui/input';
import { Label } from '../ui/label';
import { Select } from '../ui/select';
import { type AddFormState } from './registryViewUtils';
import type { Dispatch, SetStateAction } from 'react';

/**
 * The "Add channel" dialog of the channel registry. The form lives in
 * ChannelRegistryView, so text typed before an Escape close is still there on
 * the next open; Cancel clears it.
 */
export function AddChannelDialog({
  form,
  setForm,
  error,
  onAdd,
  onCancel,
  onClose,
}: {
  form: AddFormState;
  setForm: Dispatch<SetStateAction<AddFormState>>;
  error: string;
  onAdd: () => void;
  onCancel: () => void;
  onClose: () => void;
}) {
  const t = useT();
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('channel_registry_add_channel_title')}</DialogTitle>
        </DialogHeader>
        <div className="space-y-3 py-1">
          <div className="space-y-1">
            <Label className="text-micro uppercase tracking-wider text-muted-foreground font-medium">
              {t('channel_registry_channel_name_required')}
            </Label>
            <Input
              aria-label={t('channel_registry_channel_name_required')}
              className="h-7 text-sm"
              placeholder={t('channel_registry_channel_name_placeholder')}
              value={form.channel}
              onChange={(e) => setForm((f) => ({ ...f, channel: e.target.value }))}
              onKeyDown={(e) => e.key === 'Enter' && onAdd()}
              autoFocus
            />
            {error && <p className="text-xs text-destructive">{error}</p>}
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label className="text-micro uppercase tracking-wider text-muted-foreground font-medium">
                {t('channel_registry_category')}
              </Label>
              <Input
                aria-label={t('channel_registry_category')}
                className="h-7 text-sm"
                placeholder={t('channel_registry_category_placeholder')}
                value={form.category}
                onChange={(e) => setForm((f) => ({ ...f, category: e.target.value }))}
              />
            </div>
            <div className="space-y-1">
              <Label className="text-micro uppercase tracking-wider text-muted-foreground font-medium">
                {t('channel_registry_subcategory')}
              </Label>
              <Input
                aria-label={t('channel_registry_subcategory')}
                className="h-7 text-sm"
                placeholder={t('channel_registry_subcategory_placeholder')}
                value={form.subcategory}
                onChange={(e) => setForm((f) => ({ ...f, subcategory: e.target.value }))}
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label className="text-micro uppercase tracking-wider text-muted-foreground font-medium">
                {t('channel_registry_country')}
              </Label>
              <Input
                aria-label={t('channel_registry_country')}
                className="h-7 text-sm"
                placeholder={t('channel_registry_country_placeholder')}
                value={form.country}
                onChange={(e) => setForm((f) => ({ ...f, country: e.target.value }))}
              />
            </div>
            <div className="space-y-1">
              <Label className="text-micro uppercase tracking-wider text-muted-foreground font-medium">
                {t('channel_registry_language')}
              </Label>
              <Input
                aria-label={t('channel_registry_language')}
                className="h-7 text-sm"
                placeholder={t('channel_registry_language_placeholder')}
                value={form.language}
                onChange={(e) => setForm((f) => ({ ...f, language: e.target.value }))}
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label className="text-micro uppercase tracking-wider text-muted-foreground font-medium">
                {t('channel_registry_region')}
              </Label>
              <Input
                aria-label={t('channel_registry_region')}
                className="h-7 text-sm"
                placeholder={t('channel_registry_region_placeholder_add')}
                value={form.region}
                onChange={(e) => setForm((f) => ({ ...f, region: e.target.value }))}
              />
            </div>
            <div className="space-y-1">
              <Label className="text-micro uppercase tracking-wider text-muted-foreground font-medium">
                {t('channel_registry_status_label')}
              </Label>
              <Select
                fieldSize="xs"
                aria-label={t('channel_registry_status_label')}
                className="h-7 text-sm"
                value={form.status}
                onChange={(e) =>
                  setForm((f) => ({
                    ...f,
                    status: e.target.value as RegistryChannel['status'],
                  }))
                }
              >
                <option value="active">{t('channel_registry_status_active_lc')}</option>
                <option value="inactive">{t('channel_registry_status_inactive_lc')}</option>
                <option value="dormant">{t('channel_registry_status_dormant_lc')}</option>
                <option value="experimental">{t('channel_registry_status_experimental_lc')}</option>
              </Select>
            </div>
          </div>
          <div className="space-y-1">
            <Label className="text-micro uppercase tracking-wider text-muted-foreground font-medium">
              {t('channel_registry_notes')}
            </Label>
            <Input
              aria-label={t('channel_registry_notes')}
              className="h-7 text-sm"
              placeholder={t('channel_registry_notes_placeholder_add')}
              value={form.notes}
              onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))}
            />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" size="sm" onClick={onCancel}>
            {t('common_cancel')}
          </Button>
          <Button size="sm" onClick={onAdd}>
            {t('channel_registry_add_channel_button')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
