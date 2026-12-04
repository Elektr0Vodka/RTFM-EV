import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { MessageInput } from '../components/MessageInput';
import { PictureSendDialog } from '../components/PictureSendDialog';

const encoder = { encodeBody: vi.fn() };

vi.mock('../utils/mcoimgEncode', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../utils/mcoimgEncode')>();
  return {
    ...actual,
    loadMcoImgV3: vi.fn(async () => encoder),
    imageFileToSource: vi.fn(async () => ({
      width: 100,
      height: 100,
      pixelsAt: () => new Uint8ClampedArray(0),
    })),
    fitToBudget: vi.fn(async () => ({
      body: new Uint8Array([1, 2, 3]),
      width: 20,
      height: 20,
      pixels: new Array(400).fill(0),
    })),
  };
});

const encode = await import('../utils/mcoimgEncode');

beforeEach(() => {
  vi.clearAllMocks();
});

function pickFile() {
  const input = screen.getByLabelText(/choose a picture/i);
  const file = new File([new Uint8Array([0x89, 0x50])], 'cat.png', { type: 'image/png' });
  fireEvent.change(input, { target: { files: [file] } });
}

describe('PictureSendDialog', () => {
  it('encodes the picked file and shows its size against the channel budget', async () => {
    render(
      <PictureSendDialog
        open
        target="channel"
        senderName="Mike"
        onClose={() => {}}
        onSend={vi.fn()}
      />
    );
    const send = screen.getByRole('button', { name: /^send$/i });
    expect(send).toBeDisabled();

    pickFile();

    await waitFor(() => expect(screen.getByText(/3 \/ 159 bytes/)).toBeInTheDocument());
    expect(screen.getByText(/20 × 20/)).toBeInTheDocument();
    expect(send).toBeEnabled();
    expect(encode.fitToBudget).toHaveBeenCalledWith(expect.anything(), 159, {
      compressionLevel: 'normal',
      paletteProfile: 2,
      encoder,
    });
  });

  it('uses the DM budget for a direct message', async () => {
    render(<PictureSendDialog open target="dm" onClose={() => {}} onSend={vi.fn()} />);
    pickFile();
    await waitFor(() => expect(screen.getByText(/3 \/ 125 bytes/)).toBeInTheDocument());
  });

  it('sends the body as base64 and closes', async () => {
    const onSend = vi.fn(async () => {});
    const onClose = vi.fn();
    render(
      <PictureSendDialog
        open
        target="channel"
        senderName="Mike"
        onClose={onClose}
        onSend={onSend}
      />
    );
    pickFile();
    const send = screen.getByRole('button', { name: /^send$/i });
    await waitFor(() => expect(send).toBeEnabled());
    fireEvent.click(send);
    await waitFor(() => expect(onSend).toHaveBeenCalledWith('AQID'));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
  });
});

describe('MessageInput picture button', () => {
  it('loads the encoder only when the picture dialog opens', async () => {
    render(
      <MessageInput
        onSend={vi.fn(async () => {})}
        onSendPicture={vi.fn(async () => {})}
        disabled={false}
        conversationType="channel"
        senderName="Mike"
      />
    );
    expect(encode.loadMcoImgV3).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: /send a picture/i }));

    await waitFor(() => expect(encode.loadMcoImgV3).toHaveBeenCalledTimes(1));
  });

  it('has no picture button without a send handler', () => {
    render(<MessageInput onSend={vi.fn(async () => {})} disabled={false} />);
    expect(screen.queryByRole('button', { name: /send a picture/i })).toBeNull();
  });
});
