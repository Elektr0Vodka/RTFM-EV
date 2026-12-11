import { useId, useMemo, useState } from 'react';
import { Hash } from 'lucide-react';
import { type RegistryChannel } from '../../lib/channelManager';
import { buildAutoFillFromGeo, isVeiligheidsregio, matchDutchChannel } from '../../lib/dutchGeo';
import { useT } from '../../i18n';
import { Button } from '../ui/button';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '../ui/dialog';
import { Input } from '../ui/input';
import { Label } from '../ui/label';
import { DateTimeField } from '../DateTimeField';
import { cn } from '@/lib/utils';
import { Select } from '../ui/select';
import { Textarea } from '../ui/textarea';
import { Checkbox } from '../ui/checkbox';
import { mergeScopes, parseCSV } from './registryViewUtils';

// ── Edit modal ────────────────────────────────────────────────────────────────

interface EditFormState {
  category: string;
  subcategory: string;
  country: string;
  region: string;
  language: string;
  scopes: string;
  tags: string;
  notes: string;
  status: RegistryChannel['status'];
  source: RegistryChannel['source'];
  alias_of: string;
  verified: boolean;
  recommended: boolean;
  private: boolean;
  lastHeard: string;
  added: string;
}

function channelToEditForm(e: RegistryChannel): EditFormState {
  return {
    category: e.category,
    subcategory: e.subcategory,
    country: e.country,
    region: e.region,
    language: e.language.join(', '),
    scopes: e.scopes.join(', '),
    tags: e.tags.join(', '),
    notes: e.notes,
    status: e.status,
    source: e.source,
    alias_of: e.alias_of ?? '',
    verified: e.verified,
    recommended: e.recommended,
    private: e.private ?? false,
    lastHeard: e.lastHeard ? e.lastHeard.slice(0, 10) : '',
    added: e.added ?? '',
  };
}

export function EditChannelModal({
  channel,
  categoryMap,
  onSave,
  onClose,
}: {
  channel: RegistryChannel;
  categoryMap: Map<string, Set<string>>;
  onSave: (patch: Partial<RegistryChannel>) => void;
  onClose: () => void;
}) {
  const t = useT();
  const catListId = useId();
  const subListId = useId();
  const [form, setForm] = useState<EditFormState>(() => channelToEditForm(channel));

  // Dutch geo auto-fill: detect if channel name maps to a known Dutch location
  const geoMatch = useMemo(() => matchDutchChannel(channel.channel), [channel.channel]);
  const geoFill = useMemo(() => (geoMatch ? buildAutoFillFromGeo(geoMatch) : null), [geoMatch]);

  function applyGeoFill() {
    if (!geoFill) return;
    setForm((f) => ({
      ...f,
      country: geoFill.country,
      region: geoFill.region,
      language: f.language || 'NL',
      category: f.category || geoFill.category,
      subcategory: f.subcategory || geoFill.subcategory,
      // Merge scopes: keep existing ones, add new geo scopes that aren't already present
      scopes: mergeScopes(f.scopes, geoFill.scopes),
    }));
  }

  const subOptions = useMemo(() => {
    const key = form.category.trim().toLowerCase();
    const subs = categoryMap.get(key);
    return subs ? [...subs].sort() : [];
  }, [form.category, categoryMap]);

  function handleSave() {
    const patch: Partial<RegistryChannel> = {
      category: form.category.trim(),
      subcategory: form.subcategory.trim(),
      country: form.country.trim(),
      region: form.region.trim(),
      language: parseCSV(form.language.toUpperCase()),
      scopes: parseCSV(form.scopes),
      tags: parseCSV(form.tags),
      notes: form.notes.trim(),
      status: form.status,
      source: form.source,
      alias_of: form.alias_of.trim() || null,
      verified: form.verified,
      recommended: form.recommended,
      private: form.private,
      added: form.added || null,
    };
    if (form.lastHeard) {
      // Preserve time component if it exists, otherwise use noon UTC to avoid TZ shift
      const existing = channel.lastHeard;
      if (existing && existing.slice(0, 10) === form.lastHeard) {
        patch.lastHeard = existing;
      } else {
        patch.lastHeard = `${form.lastHeard}T12:00:00.000Z`;
      }
    }
    onSave(patch);
    onClose();
  }

  const inputCls = 'h-7 text-sm';
  const dateInputCls = 'h-7 px-3 pr-7 text-sm';
  const labelCls = 'text-micro uppercase tracking-wider text-muted-foreground font-medium';

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent size="lg" className="max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Hash className="h-4 w-4" />
            {channel.channel}
          </DialogTitle>
        </DialogHeader>

        <div className="space-y-3 py-1">
          {/* Dutch geo auto-fill banner */}
          {geoFill && (
            <div className="flex items-center justify-between gap-2 rounded border border-blue-500/30 bg-blue-500/5 px-3 py-2 text-xs">
              <div className="flex items-center gap-1.5 min-w-0">
                <span className="text-lg leading-none">🇳🇱</span>
                <span className="text-muted-foreground">
                  {t('channel_registry_geo_detected')}{' '}
                  <span className="font-medium text-foreground">{geoMatch?.name}</span>
                  {' - '}
                  <span className="font-medium text-foreground">{geoFill.region}</span>
                  {', '}
                  {/* cvd-decorative: highlight next to a text label */}
                  <span className="text-orange-600 dark:text-orange-400 font-medium">
                    {t('channel_registry_geo_vr_label')} {geoMatch?.veiligheidsregio}
                  </span>
                </span>
              </div>
              <Button
                size="sm"
                variant="outline"
                className="h-6 text-micro px-2 shrink-0"
                onClick={applyGeoFill}
              >
                {t('channel_registry_auto_fill')}
              </Button>
            </div>
          )}

          {/* Category + Subcategory */}
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label className={labelCls}>{t('channel_registry_category')}</Label>
              <Input
                aria-label={t('channel_registry_category')}
                list={catListId}
                className={inputCls}
                value={form.category}
                onChange={(e) => setForm((f) => ({ ...f, category: e.target.value }))}
                placeholder={t('channel_registry_category_placeholder')}
              />
              <datalist id={catListId}>
                {[...categoryMap.keys()].sort().map((k) => (
                  <option key={k} value={k.charAt(0).toUpperCase() + k.slice(1)} />
                ))}
              </datalist>
            </div>
            <div className="space-y-1">
              <Label className={labelCls}>{t('channel_registry_subcategory')}</Label>
              <Input
                aria-label={t('channel_registry_subcategory')}
                list={subListId}
                className={inputCls}
                value={form.subcategory}
                onChange={(e) => setForm((f) => ({ ...f, subcategory: e.target.value }))}
                placeholder={t('channel_registry_subcategory_placeholder')}
              />
              <datalist id={subListId}>
                {subOptions.map((s) => (
                  <option key={s} value={s} />
                ))}
              </datalist>
            </div>
          </div>

          {/* Country + Region */}
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label className={labelCls}>{t('channel_registry_country')}</Label>
              <Input
                aria-label={t('channel_registry_country')}
                className={inputCls}
                value={form.country}
                onChange={(e) => setForm((f) => ({ ...f, country: e.target.value }))}
                placeholder={t('channel_registry_country_placeholder')}
              />
            </div>
            <div className="space-y-1">
              <Label className={labelCls}>{t('channel_registry_region')}</Label>
              <Input
                aria-label={t('channel_registry_region')}
                className={inputCls}
                value={form.region}
                onChange={(e) => setForm((f) => ({ ...f, region: e.target.value }))}
                placeholder={t('channel_registry_region_placeholder_edit')}
              />
            </div>
          </div>

          {/* Language + Status + Source */}
          <div className="grid grid-cols-3 gap-3">
            <div className="space-y-1">
              <Label className={labelCls}>{t('channel_registry_language')}</Label>
              <Input
                aria-label={t('channel_registry_language')}
                className={inputCls}
                value={form.language}
                onChange={(e) => setForm((f) => ({ ...f, language: e.target.value }))}
                placeholder={t('channel_registry_language_placeholder')}
              />
              <p className="text-micro text-muted-foreground">
                {t('channel_registry_comma_separated')}
              </p>
            </div>
            <div className="space-y-1">
              <Label className={labelCls}>{t('channel_registry_status_label')}</Label>
              <Select
                fieldSize="xs"
                aria-label={t('channel_registry_status_label')}
                className="h-7 text-sm"
                value={form.status}
                onChange={(e) =>
                  setForm((f) => ({ ...f, status: e.target.value as RegistryChannel['status'] }))
                }
              >
                <option value="active">{t('channel_registry_status_active')}</option>
                <option value="inactive">{t('channel_registry_status_inactive')}</option>
                <option value="dormant">{t('channel_registry_status_dormant')}</option>
                <option value="experimental">{t('channel_registry_status_experimental')}</option>
              </Select>
            </div>
            <div className="space-y-1">
              <Label className={labelCls}>{t('channel_registry_source_label')}</Label>
              <Select
                fieldSize="xs"
                aria-label={t('channel_registry_source_label')}
                className="h-7 text-sm"
                value={form.source}
                onChange={(e) =>
                  setForm((f) => ({ ...f, source: e.target.value as RegistryChannel['source'] }))
                }
              >
                <option value="manual">{t('channel_registry_source_manual_user')}</option>
                <option value="imported">{t('channel_registry_source_imported')}</option>
                <option value="radio">{t('channel_registry_source_radio')}</option>
                <option value="finder">{t('channel_registry_source_finder')}</option>
                <option value="mention">{t('channel_registry_source_mention')}</option>
              </Select>
            </div>
          </div>

          {/* Scopes */}
          <div className="space-y-1">
            <Label className={labelCls}>{t('channel_registry_scopes')}</Label>
            <Input
              aria-label={t('channel_registry_scopes')}
              className={inputCls}
              value={form.scopes}
              onChange={(e) => setForm((f) => ({ ...f, scopes: e.target.value }))}
              placeholder={t('channel_registry_scopes_placeholder')}
            />
            <p className="text-micro text-muted-foreground">
              {t('channel_registry_scopes_helper_prefix')}{' '}
              <a
                href="https://meshwiki.nl/wiki/Lijst_van_regio%27s"
                target="_blank"
                rel="noopener noreferrer"
                className="underline hover:text-foreground"
              >
                {t('channel_registry_scopes_meshwiki_link')}
              </a>
            </p>
            {/* Scope pills preview */}
            {parseCSV(form.scopes).length > 0 && (
              <div className="flex flex-wrap gap-1 pt-0.5">
                {parseCSV(form.scopes).map((s) => (
                  <span
                    key={s}
                    className={cn(
                      'inline-flex items-center rounded px-1.5 py-0.5 text-micro font-medium',
                      isVeiligheidsregio(s)
                        ? 'bg-orange-500/15 text-orange-700 dark:text-orange-400 ring-1 ring-orange-500/30' // cvd-decorative: labelled region chip
                        : 'bg-muted text-muted-foreground'
                    )}
                  >
                    {s}
                  </span>
                ))}
              </div>
            )}
          </div>

          {/* Tags */}
          <div className="space-y-1">
            <Label className={labelCls}>{t('channel_registry_tags')}</Label>
            <Input
              aria-label={t('channel_registry_tags')}
              className={inputCls}
              value={form.tags}
              onChange={(e) => setForm((f) => ({ ...f, tags: e.target.value }))}
              placeholder={t('channel_registry_tags_placeholder')}
            />
            <p className="text-micro text-muted-foreground">
              {t('channel_registry_comma_separated')}
            </p>
          </div>

          {/* Alias of */}
          <div className="space-y-1">
            <Label className={labelCls}>{t('channel_registry_alias_of')}</Label>
            <Input
              aria-label={t('channel_registry_alias_of')}
              className={inputCls}
              value={form.alias_of}
              onChange={(e) => setForm((f) => ({ ...f, alias_of: e.target.value }))}
              placeholder={t('channel_registry_alias_of_placeholder')}
            />
          </div>

          {/* Notes */}
          <div className="space-y-1">
            <Label className={labelCls}>{t('channel_registry_notes')}</Label>
            <Textarea
              fieldSize="sm"
              aria-label={t('channel_registry_notes')}
              className="min-h-[60px] resize-y px-3"
              value={form.notes}
              onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))}
              placeholder={t('channel_registry_notes_placeholder')}
            />
          </div>

          {/* Last Heard + Added */}
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label className={labelCls}>{t('channel_registry_last_heard_label')}</Label>
              <DateTimeField
                mode="date"
                fullWidth
                className={dateInputCls}
                value={form.lastHeard}
                onChange={(v) => setForm((f) => ({ ...f, lastHeard: v }))}
              />
            </div>
            <div className="space-y-1">
              <Label className={labelCls}>{t('channel_registry_added_label')}</Label>
              <DateTimeField
                mode="date"
                fullWidth
                className={dateInputCls}
                value={form.added}
                onChange={(v) => setForm((f) => ({ ...f, added: v }))}
              />
            </div>
          </div>

          {/* Verified + Recommended + Private */}
          <div className="flex gap-6 pt-1">
            <label className="flex items-center gap-2 text-sm cursor-pointer">
              <Checkbox
                size="sm"
                checked={form.verified}
                onChange={(e) => setForm((f) => ({ ...f, verified: e.target.checked }))}
              />
              {t('channel_registry_verified')}
            </label>
            <label className="flex items-center gap-2 text-sm cursor-pointer">
              <Checkbox
                size="sm"
                checked={form.recommended}
                onChange={(e) => setForm((f) => ({ ...f, recommended: e.target.checked }))}
              />
              {t('channel_registry_recommended')}
            </label>
            <label
              className="flex items-center gap-2 text-sm cursor-pointer"
              title={t('channel_registry_private_title')}
            >
              <Checkbox
                size="sm"
                tone="destructive"
                checked={form.private}
                onChange={(e) => setForm((f) => ({ ...f, private: e.target.checked }))}
              />
              <span className={form.private ? 'text-destructive font-medium' : ''}>
                {t('channel_registry_private_label')}
              </span>
            </label>
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" size="sm" onClick={onClose}>
            {t('common_cancel')}
          </Button>
          <Button size="sm" onClick={handleSave}>
            {t('common_save')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
