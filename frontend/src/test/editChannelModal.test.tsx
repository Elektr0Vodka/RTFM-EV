import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { EditChannelModal } from '../components/channelRegistry/EditChannelModal';
import type { RegistryChannel } from '../lib/channelManager';

const channel: RegistryChannel = {
  channel: '#ops',
  category: 'Local',
  subcategory: '',
  region: '',
  language: ['NL'],
  status: 'active',
  verified: false,
  recommended: false,
  alias_of: null,
  notes: ' first note ',
  tags: ['a', 'b'],
  scopes: ['nl-ut'],
  country: '',
  firstSeen: null,
  lastHeard: '2024-03-01T10:15:00.000Z',
  added: '2024-01-01',
  packets: 0,
  source: 'manual',
};

const categoryMap = new Map<string, Set<string>>([
  ['local', new Set(['Club', 'City'])],
  ['regional', new Set()],
]);

function open(ch: RegistryChannel = channel) {
  const onSave = vi.fn();
  const onClose = vi.fn();
  render(
    <EditChannelModal channel={ch} categoryMap={categoryMap} onSave={onSave} onClose={onClose} />
  );
  return { onSave, onClose };
}

describe('EditChannelModal', () => {
  it('opens as a named dialog with the form filled from the channel', () => {
    open();
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: '#ops' })).toBeInTheDocument();
    expect(screen.getByLabelText('Category')).toHaveValue('Local');
    expect(screen.getByLabelText('Language')).toHaveValue('NL');
    expect(screen.getByLabelText('Tags')).toHaveValue('a, b');
    expect(screen.getByLabelText('Scopes')).toHaveValue('nl-ut');
  });

  it('saves the edited fields, split and trimmed, then closes', () => {
    const { onSave, onClose } = open();
    fireEvent.change(screen.getByLabelText('Tags'), { target: { value: ' x ,y,, z' } });
    fireEvent.change(screen.getByLabelText('Language'), { target: { value: 'nl, de' } });
    fireEvent.change(screen.getByLabelText('Alias of'), { target: { value: '  #main ' } });
    fireEvent.change(screen.getByLabelText('Status'), { target: { value: 'dormant' } });
    fireEvent.click(screen.getByRole('checkbox', { name: 'Verified' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    expect(onSave).toHaveBeenCalledTimes(1);
    const patch = onSave.mock.calls[0][0];
    expect(patch).toMatchObject({
      tags: ['x', 'y', 'z'],
      language: ['NL', 'DE'],
      alias_of: '#main',
      status: 'dormant',
      verified: true,
      notes: 'first note',
    });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('keeps the original time of day when the heard date is unchanged', () => {
    const { onSave } = open();
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(onSave.mock.calls[0][0].lastHeard).toBe('2024-03-01T10:15:00.000Z');
    expect(onSave.mock.calls[0][0].alias_of).toBeNull();
  });

  it('closes without saving on Cancel', () => {
    const first = open();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(first.onClose).toHaveBeenCalledTimes(1);
    expect(first.onSave).not.toHaveBeenCalled();
  });

  it('closes on Escape', () => {
    const { onClose, onSave } = open();
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    expect(onClose).toHaveBeenCalled();
    expect(onSave).not.toHaveBeenCalled();
  });

  it('offers the known categories and, for the typed category, its subcategories', () => {
    open();
    const options = (list: string | null) =>
      Array.from(document.querySelectorAll(`datalist[id="${list}"] option`)).map((o) =>
        o.getAttribute('value')
      );
    const catList = screen.getByLabelText('Category').getAttribute('list');
    const subList = screen.getByLabelText('Subcategory').getAttribute('list');
    expect(options(catList)).toEqual(['Local', 'Regional']);
    expect(options(subList)).toEqual(['City', 'Club']);
    fireEvent.change(screen.getByLabelText('Category'), { target: { value: 'Regional' } });
    expect(options(subList)).toEqual([]);
  });

  it('shows a pill per scope', () => {
    open();
    fireEvent.change(screen.getByLabelText('Scopes'), { target: { value: 'nl-ut, vr-vrgz' } });
    expect(screen.getByText('vr-vrgz')).toBeInTheDocument();
    expect(screen.getByText('nl-ut')).toBeInTheDocument();
  });

  it('offers to fill in a known Dutch place and merges scopes instead of replacing them', () => {
    open({ ...channel, channel: '#utrecht', scopes: ['mine'], category: '', language: [] });
    expect(screen.getByText(/Detected/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Auto-fill' }));
    expect(screen.getByLabelText('Country')).toHaveValue('Netherlands');
    expect(screen.getByLabelText('Category')).toHaveValue('Regional');
    expect(screen.getByLabelText('Language')).toHaveValue('NL');
    const scopes = (screen.getByLabelText('Scopes') as HTMLInputElement).value;
    expect(scopes).toContain('mine');
    expect(scopes.split(',').length).toBeGreaterThan(1);
  });

  it('does not offer auto-fill for a channel that is no known place', () => {
    open();
    expect(screen.queryByRole('button', { name: 'Auto-fill' })).not.toBeInTheDocument();
  });
});
