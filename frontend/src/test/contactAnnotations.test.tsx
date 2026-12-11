import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ContactAnnotations } from '../components/contactInfo/ContactAnnotations';
import type { TFn } from '../i18n/I18nProvider';
import { translate, type Catalog } from '../i18n/i18n';
import en from '../i18n/locales/en.json';
import type { Contact } from '../types';

const mocks = vi.hoisted(() => ({
  updateContactAnnotations: vi.fn(),
  toastSuccess: vi.fn(),
  toastError: vi.fn(),
}));

vi.mock('../api', () => ({
  api: { updateContactAnnotations: mocks.updateContactAnnotations },
}));

vi.mock('../components/ui/sonner', () => ({
  toast: { success: mocks.toastSuccess, error: mocks.toastError },
}));

const t: TFn = (key, params) =>
  translate({ en: en as unknown as Catalog, nl: {}, de: {} }, 'en', key, params);

const KEY = 'aa'.repeat(32);
const OWNER_KEY = 'bb'.repeat(32);
const OWN_RADIO = 'cc'.repeat(32);

function makeContact(overrides: Partial<Contact> = {}): Contact {
  return {
    public_key: KEY,
    name: 'Hilltop',
    type: 2,
    flags: 0,
    direct_path: null,
    direct_path_len: -1,
    direct_path_hash_mode: -1,
    last_advert: null,
    lat: null,
    lon: null,
    last_seen: null,
    on_radio: false,
    favorite: false,
    radio_policy: 'auto',
    last_contacted: null,
    last_read_at: null,
    first_seen: null,
    ...overrides,
  } as Contact;
}

const owner = makeContact({ public_key: OWNER_KEY, name: 'Owen' });

function setup(contact: Contact, extra: Partial<Parameters<typeof ContactAnnotations>[0]> = {}) {
  const onOpenContact = vi.fn();
  const onOpenConversation = vi.fn();
  render(
    <ContactAnnotations
      contact={contact}
      contacts={[contact, owner]}
      t={t}
      onOpenContact={onOpenContact}
      onOpenConversation={onOpenConversation}
      {...extra}
    />
  );
  return { onOpenContact, onOpenConversation };
}

describe('ContactAnnotations', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.updateContactAnnotations.mockResolvedValue({ status: 'ok' });
  });

  it('shows the stored values of the contact', () => {
    setup(
      makeContact({
        notes: 'Roof mast',
        owner_info: 'Call 555',
        manual_lat: 51.5,
        manual_lon: 4.25,
        battery_chemistry: 'lifepo4',
        vessel_type: 'sailing',
      })
    );
    expect(screen.getByLabelText(t('contact_notes_label'))).toHaveValue('Roof mast');
    expect(screen.getByLabelText(t('contact_owner_info_label'))).toHaveValue('Call 555');
    expect(screen.getByLabelText(t('contact_manual_lat'))).toHaveValue(51.5);
    expect(screen.getByLabelText(t('contact_manual_lon'))).toHaveValue(4.25);
    expect(screen.getByLabelText(t('contact_battery_chemistry_label'))).toHaveValue('lifepo4');
    expect(screen.getByLabelText(t('contact_vessel_type_label'))).toHaveValue('sailing');
  });

  it('saves edited notes and reports success', async () => {
    setup(makeContact());
    fireEvent.change(screen.getByLabelText(t('contact_notes_label')), {
      target: { value: 'New note' },
    });
    fireEvent.click(screen.getByRole('button', { name: t('contact_notes_save') }));
    await waitFor(() =>
      expect(mocks.toastSuccess).toHaveBeenCalledWith(t('contact_annotations_saved'))
    );
    expect(mocks.updateContactAnnotations).toHaveBeenCalledWith(KEY, { notes: 'New note' });
  });

  it('saves blank notes and owner info as null', async () => {
    setup(makeContact({ notes: 'old', owner_info: 'old' }));
    fireEvent.change(screen.getByLabelText(t('contact_notes_label')), { target: { value: '  ' } });
    fireEvent.click(screen.getByRole('button', { name: t('contact_notes_save') }));
    await waitFor(() =>
      expect(mocks.updateContactAnnotations).toHaveBeenCalledWith(KEY, { notes: null })
    );
    fireEvent.change(screen.getByLabelText(t('contact_owner_info_label')), {
      target: { value: '' },
    });
    fireEvent.click(screen.getByRole('button', { name: t('contact_owner_info_save') }));
    await waitFor(() =>
      expect(mocks.updateContactAnnotations).toHaveBeenCalledWith(KEY, { owner_info: null })
    );
  });

  it('shows an error toast with the reason when saving fails', async () => {
    mocks.updateContactAnnotations.mockRejectedValue(new Error('disk full'));
    setup(makeContact());
    fireEvent.click(screen.getByRole('button', { name: t('contact_notes_save') }));
    await waitFor(() =>
      expect(mocks.toastError).toHaveBeenCalledWith(t('contact_annotations_save_failed'), {
        description: 'disk full',
      })
    );
    expect(mocks.toastSuccess).not.toHaveBeenCalled();
  });

  it('saves the manual position as numbers and clears it', async () => {
    setup(makeContact({ manual_lat: 1, manual_lon: 2 }));
    fireEvent.change(screen.getByLabelText(t('contact_manual_lat')), { target: { value: '52.1' } });
    fireEvent.click(screen.getByRole('button', { name: t('contact_manual_location_save') }));
    await waitFor(() =>
      expect(mocks.updateContactAnnotations).toHaveBeenCalledWith(KEY, {
        manual_lat: 52.1,
        manual_lon: 2,
      })
    );
    fireEvent.click(screen.getByRole('button', { name: t('common_clear') }));
    await waitFor(() =>
      expect(mocks.updateContactAnnotations).toHaveBeenLastCalledWith(KEY, {
        manual_lat: null,
        manual_lon: null,
      })
    );
    expect(screen.getByLabelText(t('contact_manual_lat'))).toHaveValue(null);
  });

  it('saves a battery chemistry, power source and vessel type chosen from the selects', async () => {
    setup(makeContact());
    fireEvent.change(screen.getByLabelText(t('contact_battery_chemistry_label')), {
      target: { value: 'nmc' },
    });
    await waitFor(() =>
      expect(mocks.updateContactAnnotations).toHaveBeenCalledWith(KEY, {
        battery_chemistry: 'nmc',
      })
    );
    fireEvent.change(screen.getByLabelText(t('contact_battery_chemistry_label')), {
      target: { value: '' },
    });
    await waitFor(() =>
      expect(mocks.updateContactAnnotations).toHaveBeenLastCalledWith(KEY, {
        battery_chemistry: null,
      })
    );
    const power = screen.getByLabelText(t('contact_power_source_label')) as HTMLSelectElement;
    const firstOverride = power.options[1].value;
    fireEvent.change(power, { target: { value: firstOverride } });
    await waitFor(() =>
      expect(mocks.updateContactAnnotations).toHaveBeenLastCalledWith(KEY, {
        power_source: firstOverride,
      })
    );
    const vessel = screen.getByLabelText(t('contact_vessel_type_label')) as HTMLSelectElement;
    const firstVessel = vessel.options[1].value;
    fireEvent.change(vessel, { target: { value: firstVessel } });
    await waitFor(() =>
      expect(mocks.updateContactAnnotations).toHaveBeenLastCalledWith(KEY, {
        vessel_type: firstVessel,
      })
    );
  });

  it('lowercases the owner key and blocks saving an unknown one', () => {
    setup(makeContact());
    const input = screen.getByLabelText(t('contact_owner_placeholder'));
    fireEvent.change(input, { target: { value: ` ${'DD'.repeat(32)} ` } });
    expect(input).toHaveValue('dd'.repeat(32));
    expect(screen.getByText(t('contact_owner_unknown'))).toBeInTheDocument();
    expect(screen.getByRole('button', { name: t('contact_owner_save') })).toBeDisabled();
  });

  it('saves a known owner and opens its conversation from the link', async () => {
    const { onOpenConversation } = setup(makeContact({ owner_key: OWNER_KEY }));
    fireEvent.click(screen.getByRole('button', { name: 'Owen' }));
    expect(onOpenConversation).toHaveBeenCalledWith(OWNER_KEY);
    fireEvent.click(screen.getByRole('button', { name: t('contact_owner_save') }));
    await waitFor(() =>
      expect(mocks.updateContactAnnotations).toHaveBeenCalledWith(KEY, { owner_key: OWNER_KEY })
    );
  });

  it('offers the connected radio as owner and fills its key', () => {
    setup(makeContact(), { ownPublicKey: OWN_RADIO.toUpperCase() });
    fireEvent.click(screen.getByRole('button', { name: t('contact_owner_use_own_radio') }));
    expect(screen.getByLabelText(t('contact_owner_placeholder'))).toHaveValue(OWN_RADIO);
    expect(screen.getByText(t('contact_owner_own_radio'))).toBeInTheDocument();
    expect(screen.getByRole('button', { name: t('contact_owner_save') })).toBeEnabled();
    expect(
      screen.queryByRole('button', { name: t('contact_owner_use_own_radio') })
    ).not.toBeInTheDocument();
  });

  it('lists the nodes this contact owns and opens one', () => {
    const owned = makeContact({ public_key: 'dd'.repeat(32), name: 'Mast 2', owner_key: KEY });
    const { onOpenContact } = setup(makeContact(), { contacts: [makeContact(), owned] });
    expect(screen.getByText(t('contact_owned_nodes'))).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Mast 2' }));
    expect(onOpenContact).toHaveBeenCalledWith('dd'.repeat(32));
  });

  it('leaves out the owned nodes block when nothing is owned', () => {
    setup(makeContact());
    expect(screen.queryByText(t('contact_owned_nodes'))).not.toBeInTheDocument();
  });

  it('re-seeds the fields when another contact is shown', () => {
    const { rerender } = render(
      <ContactAnnotations contact={makeContact({ notes: 'first' })} contacts={[]} t={t} />
    );
    expect(screen.getByLabelText(t('contact_notes_label'))).toHaveValue('first');
    rerender(
      <ContactAnnotations
        contact={makeContact({ public_key: 'ee'.repeat(32), notes: 'second' })}
        contacts={[]}
        t={t}
      />
    );
    expect(screen.getByLabelText(t('contact_notes_label'))).toHaveValue('second');
  });

  it('gives every field and select an accessible name', () => {
    setup(makeContact());
    expect(screen.getAllByRole('textbox')).toHaveLength(3);
    for (const el of [...screen.getAllByRole('textbox'), ...screen.getAllByRole('spinbutton')]) {
      expect(el).toHaveAccessibleName();
    }
    expect(screen.getAllByRole('combobox')).toHaveLength(3);
    for (const el of screen.getAllByRole('combobox')) expect(el).toHaveAccessibleName();
  });
});
