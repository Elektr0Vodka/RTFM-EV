import { fireEvent, render, renderHook, screen, waitFor, act } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ContactGroupsSection } from '../components/contactInfo/ContactGroupsSection';
import { useSidebarContactGroups } from '../components/sidebar/useSidebarContactGroups';
import { useT } from '../i18n';
import type { ContactGroup } from '../types';
import { confirmMock } from './confirmMock';

vi.mock('../components/ui/confirm-dialog', () => import('./confirmMock'));
vi.mock('../components/ui/sonner', () => ({
  toast: { success: vi.fn(), warning: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

const KEY = 'aa'.repeat(32);
const groups: ContactGroup[] = [
  { id: 'g1', name: 'Family', contact_keys: [], channel_keys: [] },
  { id: 'g2', name: 'Friends', contact_keys: [KEY], channel_keys: [] },
];

function Section({ onUpdate }: { onUpdate: (next: ContactGroup[]) => void }) {
  const t = useT();
  return (
    <ContactGroupsSection
      t={t}
      contactKey={KEY}
      contactGroups={groups}
      onUpdateContactGroups={onUpdate}
    />
  );
}

function setup() {
  const onUpdate = vi.fn();
  render(<Section onUpdate={onUpdate} />);
  return onUpdate;
}

beforeEach(() => {
  confirmMock.mockReset().mockResolvedValue(true);
});

describe('ContactGroupsSection', () => {
  it('renames a group from the contact page', async () => {
    const onUpdate = setup();
    fireEvent.click(screen.getByRole('button', { name: 'Rename group Family' }));
    const input = screen.getByRole('textbox', { name: 'Rename group Family' });
    fireEvent.change(input, { target: { value: 'Relatives' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    await waitFor(() =>
      expect(onUpdate).toHaveBeenCalledWith([{ ...groups[0], name: 'Relatives' }, groups[1]])
    );
  });

  it('keeps Enter from reaching the question a rename opens', () => {
    setup();
    fireEvent.click(screen.getByRole('button', { name: 'Rename group Family' }));
    const input = screen.getByRole('textbox', { name: 'Rename group Family' });
    fireEvent.change(input, { target: { value: 'Friends' } });
    // false means the default action was cancelled: a browser would otherwise
    // press the focused Cancel button of the merge question with the same key.
    expect(fireEvent.keyDown(input, { key: 'Enter' })).toBe(false);
  });

  it('removes a group only after the confirm', async () => {
    confirmMock.mockResolvedValue(false);
    const onUpdate = setup();
    fireEvent.click(screen.getByRole('button', { name: 'Delete group Family' }));
    await waitFor(() => expect(confirmMock).toHaveBeenCalled());
    expect(onUpdate).not.toHaveBeenCalled();
    confirmMock.mockResolvedValue(true);
    fireEvent.click(screen.getByRole('button', { name: 'Delete group Family' }));
    await waitFor(() => expect(onUpdate).toHaveBeenCalledWith([groups[1]]));
  });

  it('adds to the existing group when the new name is already used', () => {
    const onUpdate = setup();
    const input = screen.getByRole('textbox', { name: 'New group name' });
    expect(input).toHaveAttribute('maxlength', '64');
    fireEvent.change(input, { target: { value: ' family ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create & add' }));
    expect(onUpdate).toHaveBeenCalledWith([{ ...groups[0], contact_keys: [KEY] }, groups[1]]);
  });
});

describe('useSidebarContactGroups name rules', () => {
  const setupHook = () => {
    const save = vi.fn();
    const hook = renderHook(() => useSidebarContactGroups(groups, save));
    return { save, hook };
  };

  it('does not create a second group with a used name', () => {
    const { save, hook } = setupHook();
    act(() => hook.result.current.setNewGroupName(' friends'));
    act(() => hook.result.current.handleCreateGroup());
    expect(save).not.toHaveBeenCalled();
  });

  it('asks before a rename merges two groups', async () => {
    const { save, hook } = setupHook();
    await act(async () => {
      await hook.result.current.handleRenameGroup('g1', 'FRIENDS');
    });
    expect(confirmMock).toHaveBeenCalled();
    expect(save).toHaveBeenCalledWith({ contact_groups: [{ ...groups[1] }] });
  });
});
