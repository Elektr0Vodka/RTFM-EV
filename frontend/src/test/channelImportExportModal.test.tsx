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
  it('exports each channel under its exact name', async () => {
    renderModal();
    expect(screen.getByText('Channel Import / Export')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Export' }));
    expect(mocks.downloadBlob).toHaveBeenCalledTimes(1);
    expect(mocks.downloadBlob.mock.calls[0][1]).toMatch(/^meshcore_channels_.*_all\.txt$/);
    expect(await blobText()).toContain(`\nops - ${KEY_A.toLowerCase()}\n`);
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

  it('warns about a line whose name the user has with another key, and wants a second click', async () => {
    const user = userEvent.setup();
    mocks.importChannels.mockResolvedValue({
      imported_channels: [],
      duplicate_count: 0,
      invalid_lines: [],
      decrypt_started: false,
      decrypt_total_packets: 0,
      message: 'done',
    });
    renderModal();
    await user.click(screen.getByRole('tab', { name: 'Import' }));
    const file = new File([`Ops\u200b - ${KEY_B}\nzzfree - ${'cc'.repeat(16)}\n`], 'c.txt');
    const input = document.querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.change(input, { target: { files: [file] } });

    const note = await screen.findByTestId('channel-import-clash');
    expect(note).toHaveTextContent('ops');
    expect(note).not.toHaveTextContent('zzfree');

    const importButton = screen.getByRole('button', { name: 'Import 2 channels' });
    await user.click(importButton);
    expect(mocks.importChannels).not.toHaveBeenCalled();
    expect(note).toHaveTextContent('Click Import again');

    await user.click(importButton);
    await waitFor(() => expect(mocks.importChannels).toHaveBeenCalledWith(file, true));
  });

  async function preview(text: string) {
    const user = userEvent.setup();
    renderModal();
    await user.click(screen.getByRole('tab', { name: 'Import' }));
    const input = document.querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.change(input, { target: { files: [new File([text], 'c.txt')] } });
  }

  // SHA-256('#mesh'), first 16 bytes.
  const MESH_KEY = '5b664cde0b08b220612113db980650f3';

  it('previews names as written, adding "#" only to a hashtag channel', async () => {
    await preview(`Ops - Night - ${KEY_B}\nmesh - ${MESH_KEY}\n`);

    expect(await screen.findByText('Ops - Night')).toBeInTheDocument();
    expect(await screen.findByText('#mesh')).toBeInTheDocument();
  });

  it('does not count the header comments of an export as invalid lines', async () => {
    await preview(
      `# MeshCore Channel Export - 2026-01-01\n# Format: name - 32-char-hex-key\nops2 - ${KEY_B}\n`
    );

    await screen.findByText('ops2');
    expect(screen.getByText('Invalid').previousElementSibling).toHaveTextContent('0');
  });

  it('previews an older export without the "#" it put on private names', async () => {
    await preview(
      `# Format: #channel-name - 32-char-hex-key\n#Night Ops - ${KEY_B}\n#mesh - ${MESH_KEY}\n`
    );

    expect(await screen.findByText('Night Ops')).toBeInTheDocument();
    expect(await screen.findByText('#mesh')).toBeInTheDocument();
  });
});
