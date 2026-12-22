import { useEffect, useMemo, useState } from 'react';
import { api } from '../../api';
import { getContactDisplayName } from '../../utils/pubkey';
import { type TFn } from '../../i18n';
import { toast } from '../ui/sonner';
import { TEAM_VESSEL_ICONS, TEAM_VESSEL_TYPES } from '../../utils/teamPayloads';
import {
  classifyPowerSource,
  POWER_SOURCE_LABEL_KEY,
  POWER_SOURCE_OVERRIDES,
  powerSourceFromOverride,
} from '../../utils/powerSource';
import type {
  Contact,
  ContactAnnotationsUpdate,
  PowerSourceOverride,
  VesselType,
} from '../../types';
import { Select } from '../ui/select';
import { Textarea } from '../ui/textarea';
import { SectionLabel } from './ContactInfoParts';
import { Button } from '../ui/button';

export function ContactAnnotations({
  contact,
  contacts,
  ownPublicKey = null,
  t,
  onOpenContact,
  onOpenConversation,
}: {
  contact: Contact;
  contacts: Contact[];
  /** The connected radio's public key: allowed as owner (sidebar "Owned" section). */
  ownPublicKey?: string | null;
  t: TFn;
  onOpenContact?: (publicKey: string) => void;
  onOpenConversation?: (publicKey: string) => void;
}) {
  const [notes, setNotes] = useState(contact.notes ?? '');
  const [ownerInfo, setOwnerInfo] = useState(contact.owner_info ?? '');
  const [ownerKey, setOwnerKey] = useState(contact.owner_key ?? '');
  const [manualLat, setManualLat] = useState(
    contact.manual_lat != null ? String(contact.manual_lat) : ''
  );
  const [manualLon, setManualLon] = useState(
    contact.manual_lon != null ? String(contact.manual_lon) : ''
  );
  const [batteryChemistry, setBatteryChemistry] = useState(contact.battery_chemistry ?? '');
  const [powerSource, setPowerSource] = useState(contact.power_source ?? '');
  const [vesselType, setVesselType] = useState(contact.vessel_type ?? '');

  // Re-seed local state when the pane switches contact or the row updates over WS.
  useEffect(() => {
    setNotes(contact.notes ?? '');
    setOwnerInfo(contact.owner_info ?? '');
    setOwnerKey(contact.owner_key ?? '');
    setManualLat(contact.manual_lat != null ? String(contact.manual_lat) : '');
    setManualLon(contact.manual_lon != null ? String(contact.manual_lon) : '');
    setBatteryChemistry(contact.battery_chemistry ?? '');
    setPowerSource(contact.power_source ?? '');
    setVesselType(contact.vessel_type ?? '');
  }, [
    contact.public_key,
    contact.notes,
    contact.owner_info,
    contact.owner_key,
    contact.manual_lat,
    contact.manual_lon,
    contact.battery_chemistry,
    contact.power_source,
    contact.vessel_type,
  ]);

  const ownerContact = ownerKey ? (contacts.find((c) => c.public_key === ownerKey) ?? null) : null;
  const ownedNodes = useMemo(
    () => contacts.filter((c) => c.owner_key === contact.public_key),
    [contacts, contact.public_key]
  );
  const ownKey = ownPublicKey ? ownPublicKey.toLowerCase() : null;
  const ownerIsOwnRadio = ownKey !== null && ownerKey === ownKey;
  const ownerKnown =
    ownerKey === '' || ownerIsOwnRadio || contacts.some((c) => c.public_key === ownerKey);
  const canUseOwnKey = ownKey !== null && ownKey !== contact.public_key && ownerKey !== ownKey;

  const save = async (update: ContactAnnotationsUpdate) => {
    try {
      await api.updateContactAnnotations(contact.public_key, update);
      toast.success(t('contact_annotations_saved'));
    } catch (err) {
      toast.error(t('contact_annotations_save_failed'), {
        description: err instanceof Error ? err.message : undefined,
      });
    }
  };

  return (
    <div className="px-5 py-3 border-b border-border space-y-4">
      {/* Notes */}
      <div>
        <label className="text-micro uppercase tracking-wider text-muted-foreground font-medium block mb-1">
          {t('contact_notes_label')}
        </label>
        <Textarea
          aria-label={t('contact_notes_label')}
          className="min-h-16 px-2"
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
        />
        <Button
          variant="outline"
          size="2xs"
          type="button"
          className="mt-1 border-border bg-transparent"
          onClick={() => save({ notes: notes.trim() === '' ? null : notes })}
        >
          {t('contact_notes_save')}
        </Button>
      </div>

      {/* Owner info (free text; may be auto-filled from CLI) */}
      <div>
        <label className="text-micro uppercase tracking-wider text-muted-foreground font-medium block mb-1">
          {t('contact_owner_info_label')}
        </label>
        <input
          type="text"
          aria-label={t('contact_owner_info_label')}
          className="w-full text-sm rounded border border-border bg-background p-2"
          value={ownerInfo}
          onChange={(e) => setOwnerInfo(e.target.value)}
        />
        <Button
          variant="outline"
          size="2xs"
          type="button"
          className="mt-1 border-border bg-transparent"
          onClick={() => save({ owner_info: ownerInfo.trim() === '' ? null : ownerInfo })}
        >
          {t('contact_owner_info_save')}
        </Button>
      </div>

      {/* Owner pubkey (existing contact); link opens the DM conversation */}
      <div>
        <label className="text-micro uppercase tracking-wider text-muted-foreground font-medium block mb-1">
          {t('contact_owner_label')}
        </label>
        {ownerContact && onOpenConversation ? (
          <Button
            variant="link"
            size="inline"
            type="button"
            className="text-sm underline"
            onClick={() => onOpenConversation(ownerContact.public_key)}
            title={t('contact_owner_open_dm')}
          >
            {getContactDisplayName(
              ownerContact.name,
              ownerContact.public_key,
              ownerContact.last_advert,
              ownerContact.nickname
            )}
          </Button>
        ) : ownerIsOwnRadio ? (
          <span className="text-sm">{t('contact_owner_own_radio')}</span>
        ) : ownerKey ? (
          <span className="text-sm font-mono break-all">{ownerKey}</span>
        ) : null}
        <input
          aria-label={t('contact_owner_placeholder')}
          type="text"
          placeholder={t('contact_owner_placeholder')}
          className="w-full text-sm rounded border border-border bg-background p-2 mt-1 font-mono"
          value={ownerKey}
          onChange={(e) => setOwnerKey(e.target.value.trim().toLowerCase())}
        />
        {!ownerKnown && (
          <p className="text-xs text-destructive mt-0.5">{t('contact_owner_unknown')}</p>
        )}
        <div className="mt-1 flex flex-wrap gap-1">
          <Button
            variant="outline"
            size="2xs"
            type="button"
            className="border-border bg-transparent"
            disabled={!ownerKnown}
            onClick={() => save({ owner_key: ownerKey === '' ? null : ownerKey })}
          >
            {t('contact_owner_save')}
          </Button>
          {canUseOwnKey && (
            <Button
              variant="outline"
              size="2xs"
              type="button"
              className="border-border bg-transparent"
              onClick={() => setOwnerKey(ownKey)}
              title={t('contact_owner_use_own_radio_hint')}
            >
              {t('contact_owner_use_own_radio')}
            </Button>
          )}
        </div>
      </div>

      {/* Owned nodes (reverse link) */}
      {ownedNodes.length > 0 && (
        <div>
          <SectionLabel>{t('contact_owned_nodes')}</SectionLabel>
          <div className="space-y-1">
            {ownedNodes.map((n) => (
              <Button
                variant="link"
                size="inline"
                key={n.public_key}
                type="button"
                className="block text-sm truncate whitespace-nowrap"
                onClick={() => onOpenContact?.(n.public_key)}
              >
                {getContactDisplayName(n.name, n.public_key, n.last_advert, n.nickname)}
              </Button>
            ))}
          </div>
        </div>
      )}

      {/* Manual location */}
      <div>
        <label className="text-micro uppercase tracking-wider text-muted-foreground font-medium block mb-1">
          {t('contact_manual_location_label')}
        </label>
        <div className="flex gap-2">
          <input
            aria-label={t('contact_manual_lat')}
            type="number"
            step="any"
            placeholder={t('contact_manual_lat')}
            className="w-full text-sm rounded border border-border bg-background p-2"
            value={manualLat}
            onChange={(e) => setManualLat(e.target.value)}
          />
          <input
            aria-label={t('contact_manual_lon')}
            type="number"
            step="any"
            placeholder={t('contact_manual_lon')}
            className="w-full text-sm rounded border border-border bg-background p-2"
            value={manualLon}
            onChange={(e) => setManualLon(e.target.value)}
          />
        </div>
        <div className="flex gap-2 mt-1">
          <Button
            variant="outline"
            size="2xs"
            type="button"
            className="border-border bg-transparent"
            onClick={() =>
              save({
                manual_lat: manualLat.trim() === '' ? null : Number(manualLat),
                manual_lon: manualLon.trim() === '' ? null : Number(manualLon),
              })
            }
          >
            {t('contact_manual_location_save')}
          </Button>
          <Button
            variant="outline"
            size="2xs"
            type="button"
            className="border-border bg-transparent"
            onClick={() => {
              setManualLat('');
              setManualLon('');
              save({ manual_lat: null, manual_lon: null });
            }}
          >
            {t('common_clear')}
          </Button>
        </div>
        <p className="mt-1 text-xs text-muted-foreground">{t('contact_manual_location_hint')}</p>
      </div>

      {/* Battery chemistry override (null = use the global default in Settings) */}
      <div>
        <label
          htmlFor={`battery-chemistry-${contact.public_key}`}
          className="text-micro uppercase tracking-wider text-muted-foreground font-medium block mb-1"
        >
          {t('contact_battery_chemistry_label')}
        </label>
        <Select
          id={`battery-chemistry-${contact.public_key}`}
          className="px-2"
          value={batteryChemistry}
          onChange={(e) => {
            const value = e.target.value as '' | 'lipo' | 'lifepo4' | 'lipo_hv' | 'nmc';
            setBatteryChemistry(value);
            save({ battery_chemistry: value === '' ? null : value });
          }}
        >
          <option value="">{t('contact_battery_chemistry_global_default')}</option>
          <option value="lipo">{t('settings_battery_chemistry_lipo')}</option>
          <option value="lifepo4">{t('settings_battery_chemistry_lifepo4')}</option>
          <option value="lipo_hv">{t('settings_battery_chemistry_lipo_hv')}</option>
          <option value="nmc">{t('settings_battery_chemistry_nmc')}</option>
        </Select>
        <p className="text-xs text-muted-foreground mt-1">
          {t('contact_battery_chemistry_description')}
        </p>
      </div>

      {/* Power source override (null = auto, detected from the name) */}
      <div>
        <label
          htmlFor={`power-source-${contact.public_key}`}
          className="text-micro uppercase tracking-wider text-muted-foreground font-medium block mb-1"
        >
          {t('contact_power_source_label')}
        </label>
        <Select
          id={`power-source-${contact.public_key}`}
          className="px-2"
          value={powerSource}
          onChange={(e) => {
            const value = e.target.value as '' | PowerSourceOverride;
            setPowerSource(value);
            save({ power_source: value === '' ? null : value });
          }}
        >
          <option value="">
            {t('contact_power_source_auto', {
              source: t(POWER_SOURCE_LABEL_KEY[classifyPowerSource(contact.name)]),
            })}
          </option>
          {POWER_SOURCE_OVERRIDES.map((value) => (
            <option key={value} value={value}>
              {t(POWER_SOURCE_LABEL_KEY[powerSourceFromOverride(value) ?? 'Unknown'])}
            </option>
          ))}
        </Select>
        <p className="text-xs text-muted-foreground mt-1">
          {t('contact_power_source_description')}
        </p>
      </div>

      {/* Vessel type (null = none): icon of this contact's TEAM beacons on the map */}
      <div>
        <label
          htmlFor={`vessel-type-${contact.public_key}`}
          className="text-micro uppercase tracking-wider text-muted-foreground font-medium block mb-1"
        >
          {t('contact_vessel_type_label')}
        </label>
        <Select
          id={`vessel-type-${contact.public_key}`}
          className="px-2"
          value={vesselType}
          onChange={(e) => {
            const value = e.target.value as '' | VesselType;
            setVesselType(value);
            save({ vessel_type: value === '' ? null : value });
          }}
        >
          <option value="">{t('contact_vessel_type_none')}</option>
          {TEAM_VESSEL_TYPES.map((value) => (
            <option key={value} value={value}>
              {TEAM_VESSEL_ICONS[value]} {t(`vessel_type_${value}`)}
            </option>
          ))}
        </Select>
        <p className="text-xs text-muted-foreground mt-1">{t('contact_vessel_type_description')}</p>
      </div>
    </div>
  );
}
