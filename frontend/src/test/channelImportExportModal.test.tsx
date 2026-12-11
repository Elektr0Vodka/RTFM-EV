import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  downloadBlob: vi.fn(),
  importChannels: vi.fn(),
  warning: vi.fn(),
}));

vi.mock('../utils/download', () => ({ downloadBlob: mocks.downloadBlob }));
vi.mock('../api', () => ({ api: { importChannels: mocks.importChannels } }));
vi.mock('../components/ui/sonner', () => ({
  toast: { success: vi.fn(), error: vi.fn(), warning: mocks.warning, info: vi.fn() },
}));

import { ChannelImportExportModal } from '../components/ChannelImportExportModal';
import type { Channel } from '../types';

const KEY_A = 'AA'.repeat(16);
const KEY_B = 'bb'.repeat(16);
const channels = [{ key: KEY_A, name: 'ops' } as Channel];

function renderModal(onChannelsImported = vi.fn()) {
  render(
    <ChannelImportExportModal
      open
      onClose={vi.fn()}
      channels={channels}
      crackerFoundChannels={[]}
      onChannelsImported={onChannelsImported}
    />
  );
  return onChannelsImported;
}

async function blobText(): Promise<string> {
  const blob = mocks.downloadBlob.mock.calls[0][0] as Blob;
  return await new Promise<string>((resolve) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.readAsText(blob);
  });
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('ChannelImportExportModal', () => {
  it('exports all channels as "#name - key" lines', async () => {
    renderModal();
    expect(screen.getByText('Channel Import / Export')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Export' }));
    expect(mocks.downloadBlob).toHaveBeenCalledTimes(1);
    expect(mocks.downloadBlob.mock.calls[0][1]).toMatch(/^meshcore_channels_.*_all\.txt$/);
    expect(await blobText()).toContain(`#ops - ${KEY_A.toLowerCase()}`);
  });

  it('warns instead of exporting when no channel is selected', () => {
    renderModal();
    fireEvent.click(screen.getByText('Selected channels'));
    fireEvent.click(screen.getByRole('button', { name: 'Export' }));
    expect(mocks.downloadBlob).not.toHaveBeenCalled();
    expect(mocks.warning).toHaveBeenCalled();
  });

  it('reads an import file, counts new lines and imports them', async () => {
    const user = userEvent.setup();
    mocks.importChannels.mockResolvedValue({
      imported_channels: [{ key: KEY_B.toUpperCase(), name: '#new' }],
      duplicate_count: 1,
      invalid_lines: ['bad line'],
      decrypt_started: false,
      decrypt_total_packets: 0,
      message: 'done',
    });
    const onImported = renderModal();
    await user.click(screen.getByRole('tab', { name: 'Import' }));

    const file = new File(
      [`# header\n#ops - ${KEY_A}\nnew - ${KEY_B}\nbad line\n`],
      'channels.txt',
      { type: 'text/plain' }
    );
    const input = document.querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.change(input, { target: { files: [file] } });

    const importButton = await screen.findByRole('button', { name: 'Import 1 channel' });
    expect(screen.getByText('channels.txt')).toBeInTheDocument();
    await user.click(importButton);
    await waitFor(() => expect(mocks.importChannels).toHaveBeenCalledWith(file, true));
    await waitFor(() => expect(onImported).toHaveBeenCalled());
  });
});
