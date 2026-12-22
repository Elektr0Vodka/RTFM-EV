import { act, fireEvent, render, renderHook, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ManualLocationSettings } from '../components/settings/ManualLocationSettings';
import { useContactsAndChannels } from '../hooks/useContactsAndChannels';
import type { AppSettings, Contact } from '../types';
import { contactExportRecords, type ContactRow } from '../utils/contactsTable';
import {
  getEffectiveLocation,
  isManuallyPlaced,
  setManualLocationFirst,
  withManualLocation,
} from '../utils/pathUtils';

const both = {
  public_key: 'ab'.repeat(32),
  name: 'Both',
  lat: 52,
  lon: 5,
  manual_lat: 51.5,
  manual_lon: 4.5,
} as Contact;
const advertOnly = { ...both, manual_lat: null, manual_lon: null } as Contact;
const manualOnly = { ...both, lat: null, lon: null } as Contact;

describe('manual_location_first', () => {
  afterEach(() => setManualLocationFirst(false));

  it('off: keeps the contact as it is', () => {
    expect(withManualLocation(both)).toBe(both);
    expect(getEffectiveLocation(both)).toEqual({ lat: 52, lon: 5 });
    expect(isManuallyPlaced(both)).toBe(false);
    expect(isManuallyPlaced(manualOnly)).toBe(true);
  });

  it('on: places the contact at its hand-set location and keeps the advertised one', () => {
    setManualLocationFirst(true);
    const placed = withManualLocation(both);
    expect(getEffectiveLocation(placed)).toEqual({ lat: 51.5, lon: 4.5 });
    expect([placed.advert_lat, placed.advert_lon]).toEqual([52, 5]);
    expect(isManuallyPlaced(placed)).toBe(true);
    expect(both.lat).toBe(52);
    // Twice changes nothing: the advertised pair is not overwritten.
    expect(withManualLocation(placed)).toBe(placed);
  });

  it('on: leaves contacts without a usable hand-set location alone', () => {
    setManualLocationFirst(true);
    expect(withManualLocation(advertOnly)).toBe(advertOnly);
    const unset = { ...both, manual_lat: 0, manual_lon: 0 } as Contact;
    expect(withManualLocation(unset)).toBe(unset);
    expect(isManuallyPlaced(advertOnly)).toBe(false);
  });

  it('the contact list follows the switch both ways', () => {
    const { result, rerender } = renderHook(
      ({ on }) =>
        useContactsAndChannels({
          setActiveConversation: vi.fn(),
          pendingDeleteFallbackRef: { current: false },
          hasSetDefaultConversation: { current: false },
          removeConversationMessages: vi.fn(),
          manualLocationFirst: on,
        }),
      { initialProps: { on: false } }
    );
    act(() => result.current.setContacts([both]));
    expect(result.current.contacts[0].lat).toBe(52);
    rerender({ on: true });
    expect(result.current.contacts[0].lat).toBe(51.5);
    // An update that arrives while it is on works on the stored contact.
    act(() => result.current.setContacts((prev) => prev.map((c) => ({ ...c, lat: 53 }))));
    expect(result.current.contacts[0].lat).toBe(51.5);
    rerender({ on: false });
    expect(result.current.contacts[0].lat).toBe(53);
    expect(result.current.contacts[0].advert_lat).toBeUndefined();
  });

  it('the contact export keeps the advertised position in lat and lon', () => {
    const row = {
      contact: withManualLocation(manualOnly, true),
      groupIds: [],
    } as unknown as ContactRow;
    const [placed, unplaced] = contactExportRecords(
      [{ ...row, contact: withManualLocation(both, true) }, row],
      new Map()
    );
    expect([placed.lat, placed.lon, placed.manual_lat]).toEqual([52, 5, 51.5]);
    expect([unplaced.lat, unplaced.lon, unplaced.manual_lat]).toEqual([null, null, 51.5]);
  });

  it('the switch saves both ways', () => {
    const onSave = vi.fn();
    const settings = (on?: boolean) => ({ manual_location_first: on }) as AppSettings;
    const { rerender } = render(
      <ManualLocationSettings appSettings={settings()} onSaveAppSettings={onSave} />
    );
    fireEvent.click(screen.getByRole('checkbox'));
    expect(onSave).toHaveBeenLastCalledWith({ manual_location_first: true });
    rerender(<ManualLocationSettings appSettings={settings(true)} onSaveAppSettings={onSave} />);
    fireEvent.click(screen.getByRole('checkbox'));
    expect(onSave).toHaveBeenLastCalledWith({ manual_location_first: false });
  });
});
