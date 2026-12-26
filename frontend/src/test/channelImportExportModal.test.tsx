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
import { ChannelNameClashError } from '../utils/channelNameClash';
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
    await waitFor(() => expect(mocks.importChannels).toHaveBeenCalledWith(file, true, []));
    await waitFor(() => expect(onImported).toHaveBeenCalled());
  });

  const DONE = {
    imported_channels: [],
    duplicate_count: 0,
    invalid_lines: [],
    decrypt_started: false,
    decrypt_total_packets: 0,
    message: 'done',
  };

  async function openWith(text: string) {
    const user = userEvent.setup();
    renderModal();
    await user.click(screen.getByRole('tab', { name: 'Import' }));
    const file = new File([text], 'c.txt');
    const input = document.querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.change(input, { target: { files: [file] } });
    return { user, file };
  }
  const pause = () => new Promise((resolve) => setTimeout(resolve, 650));

  it('says at once which names in the file the user already has', async () => {
    await openWith(`Ops\u200b - ${KEY_B}\nzzfree - ${'cc'.repeat(16)}\n`);

    const note = await screen.findByTestId('channel-import-clash');
    expect(note).toHaveTextContent('ops');
    expect(note).not.toHaveTextContent('zzfree');
    expect(mocks.importChannels).not.toHaveBeenCalled();
  });

  it('asks the server first and agrees only to the names it reports', async () => {
    mocks.importChannels
      .mockRejectedValueOnce(new ChannelNameClashError(['ops', 'Team']))
      .mockResolvedValue(DONE);
    // The browser sees one clash here; the server reports two.
    const { user, file } = await openWith(`Ops - ${KEY_B}\nzzfree - ${'cc'.repeat(16)}\n`);

    await user.click(await screen.findByRole('button', { name: 'Import 2 channels' }));

    // The first request agrees to nothing.
    expect(mocks.importChannels).toHaveBeenCalledTimes(1);
    expect(mocks.importChannels).toHaveBeenLastCalledWith(file, true, []);
    const note = await screen.findByTestId('channel-import-clash');
    expect(note).toHaveTextContent('ops, Team');
    expect(note).toHaveTextContent('Click Add anyway');

    await pause();
    await user.click(screen.getByRole('button', { name: 'Add anyway' }));
    await waitFor(() =>
      expect(mocks.importChannels).toHaveBeenLastCalledWith(file, true, ['ops', 'Team'])
    );
  });

  it('asks again when the server reports other names the second time', async () => {
    mocks.importChannels
      .mockRejectedValueOnce(new ChannelNameClashError(['ops']))
      .mockRejectedValueOnce(new ChannelNameClashError(['ops', 'Team']))
      .mockResolvedValue(DONE);
    const { user, file } = await openWith(`Ops - ${KEY_B}\n`);

    await user.click(await screen.findByRole('button', { name: 'Import 1 channel' }));
    await screen.findByRole('button', { name: 'Add anyway' });
    await pause();
    await user.click(screen.getByRole('button', { name: 'Add anyway' }));

    await waitFor(() =>
      expect(screen.getByTestId('channel-import-clash')).toHaveTextContent('ops, Team')
    );
    expect(mocks.importChannels).toHaveBeenCalledTimes(2);
    await pause();
    await user.click(screen.getByRole('button', { name: 'Add anyway' }));
    await waitFor(() =>
      expect(mocks.importChannels).toHaveBeenLastCalledWith(file, true, ['ops', 'Team'])
    );
  });

  it('takes a double click and a held key as one click', async () => {
    mocks.importChannels
      .mockRejectedValueOnce(new ChannelNameClashError(['ops']))
      .mockResolvedValue(DONE);
    const { user } = await openWith(`Ops - ${KEY_B}\n`);

    await user.dblClick(await screen.findByRole('button', { name: 'Import 1 channel' }));
    const again = await screen.findByRole('button', { name: 'Add anyway' });
    // Clicks that keep coming do not become an answer after a while.
    for (let i = 0; i < 4; i += 1) {
      await new Promise((resolve) => setTimeout(resolve, 250));
      await user.click(again);
    }
    expect(mocks.importChannels).toHaveBeenCalledTimes(1);

    await pause();
    await user.click(again);
    await waitFor(() => expect(mocks.importChannels).toHaveBeenCalledTimes(2));
  });

  it('shows a name from the file as it reads and says what is hidden in it', async () => {
    mocks.importChannels.mockRejectedValueOnce(new ChannelNameClashError(['Te\u202eam', '\u200b']));
    const { user } = await openWith(`zzfree - ${KEY_B}\n`);

    await user.click(await screen.findByRole('button', { name: 'Import 1 channel' }));

    const note = await screen.findByTestId('channel-import-clash');
    expect(note.textContent).not.toContain('\u202e');
    expect(note).toHaveTextContent('Team (not shown: U+202E)');
    expect(note).toHaveTextContent('a name of which nothing is shown (not shown: U+200B)');
  });

  it('reads a line that hides behind another kind of line break', async () => {
    const user = userEvent.setup();
    renderModal();
    await user.click(screen.getByRole('tab', { name: 'Import' }));
    const file = new File([`Ops - ${KEY_B}\u2028x - ${KEY_A}\n`], 'c.txt');
    const input = document.querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.change(input, { target: { files: [file] } });

    // Two lines, as the server reads it: one new (and clashing), one present.
    expect(await screen.findByTestId('channel-import-clash')).toHaveTextContent('ops');
    expect(screen.getByRole('button', { name: 'Import 1 channel' })).toBeInTheDocument();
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
