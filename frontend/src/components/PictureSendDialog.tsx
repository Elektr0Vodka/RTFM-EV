import { useCallback, useEffect, useRef, useState } from 'react';
import { useT } from '../i18n';
import {
  bytesToBase64,
  channelBodyBudget,
  dmBodyBudget,
  fitToBudget,
  imageFileToSource,
  loadMcoImgV3,
  PictureTooLargeError,
  pixelsToRgba,
  type FittedPicture,
  type McoCompression,
  type McoImgV3Api,
  type PixelSource,
} from '../utils/mcoimgEncode';
import { MCO_PALETTE_PROFILES } from '../utils/mcoimgPalettes';
import { Button } from './ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from './ui/dialog';
import { toast } from './ui/sonner';
import { Select } from './ui/select';

const DEFAULT_PROFILE = 2; // master8

interface PictureSendDialogProps {
  open: boolean;
  target: 'channel' | 'dm';
  /** Our radio name: it travels in the channel envelope and shrinks the budget. */
  senderName?: string;
  onClose: () => void;
  /** Sends the bare v3 body (base64, no 0x13 byte). */
  onSend: (bodyB64: string) => Promise<void>;
}

/** Pick an image, encode it as MCOimg v3 within the byte budget, preview, send. */
export function PictureSendDialog({
  open,
  target,
  senderName,
  onClose,
  onSend,
}: PictureSendDialogProps) {
  const t = useT();
  const budget = target === 'channel' ? channelBodyBudget(senderName ?? '') : dmBodyBudget();
  const [encoder, setEncoder] = useState<McoImgV3Api | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [source, setSource] = useState<PixelSource | null>(null);
  const [compression, setCompression] = useState<McoCompression>('normal');
  const [profile, setProfile] = useState(DEFAULT_PROFILE);
  const [picture, setPicture] = useState<FittedPicture | null>(null);
  const [encoding, setEncoding] = useState(false);
  const [encodeError, setEncodeError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const generationRef = useRef(0);
  const previewRef = useRef<HTMLCanvasElement>(null);

  // The vendored encoder is fetched the first time the dialog opens.
  useEffect(() => {
    if (!open || encoder) return;
    let cancelled = false;
    loadMcoImgV3()
      .then((api) => {
        if (!cancelled) setEncoder(api);
      })
      .catch((err: unknown) => {
        if (!cancelled) setLoadError(err instanceof Error ? err.message : String(err));
      });
    return () => {
      cancelled = true;
    };
  }, [open, encoder]);

  const encode = useCallback(
    async (
      nextSource: PixelSource,
      nextCompression: McoCompression,
      nextProfile: number,
      api: McoImgV3Api
    ) => {
      const generation = ++generationRef.current;
      setEncoding(true);
      setEncodeError(null);
      setPicture(null);
      try {
        const fitted = await fitToBudget(nextSource, budget, {
          compressionLevel: nextCompression,
          paletteProfile: nextProfile,
          encoder: api,
        });
        if (generation === generationRef.current) setPicture(fitted);
      } catch (err) {
        if (generation !== generationRef.current) return;
        setEncodeError(
          err instanceof PictureTooLargeError
            ? t('picture_send_too_large', { budget })
            : err instanceof Error
              ? err.message
              : String(err)
        );
      } finally {
        if (generation === generationRef.current) setEncoding(false);
      }
    },
    [budget, t]
  );

  // (Re)encode when the picture, an option or the encoder changes.
  useEffect(() => {
    if (source && encoder) void encode(source, compression, profile, encoder);
  }, [source, compression, profile, encoder, encode]);

  // Draw the preview from the exact pixels that will be sent (the format is lossless).
  useEffect(() => {
    const canvas = previewRef.current;
    if (!canvas || !picture) return;
    canvas.width = picture.width;
    canvas.height = picture.height;
    let context: CanvasRenderingContext2D | null;
    try {
      context = canvas.getContext('2d');
    } catch {
      return; // no canvas support (e.g. a test DOM): no preview
    }
    if (!context) return;
    const data = pixelsToRgba(picture.pixels, profile);
    context.putImageData(new ImageData(data, picture.width, picture.height), 0, 0);
  }, [picture, profile]);

  const handleFile = async (file: File | undefined) => {
    if (!file) return;
    try {
      setSource(await imageFileToSource(file));
    } catch (err) {
      setEncodeError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleSend = async () => {
    if (!picture) return;
    setSending(true);
    try {
      await onSend(bytesToBase64(picture.body));
      onClose();
    } catch (err) {
      toast.error(t('picture_send_failed'), {
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setSending(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(isOpen) => !isOpen && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t('picture_send_title')}</DialogTitle>
          <DialogDescription>
            {target === 'channel'
              ? t('picture_send_description_channel', { budget })
              : t('picture_send_description_dm', { budget })}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3 text-sm">
          <label className="block space-y-1">
            <span className="font-medium">{t('picture_send_choose')}</span>
            <input
              type="file"
              accept="image/*"
              aria-label={t('picture_send_choose')}
              disabled={sending}
              onChange={(e) => void handleFile(e.target.files?.[0])}
              className="block w-full text-sm"
            />
          </label>

          <div className="flex flex-wrap gap-3">
            <label className="flex items-center gap-2">
              {t('picture_send_compression')}
              <Select
                fieldSize="xs"
                value={compression}
                disabled={sending}
                onChange={(e) => setCompression(e.target.value as McoCompression)}
                className="h-7 text-[length:inherit] w-auto"
              >
                <option value="normal">{t('picture_send_compression_normal')}</option>
                <option value="high">{t('picture_send_compression_high')}</option>
              </Select>
            </label>
            <label className="flex items-center gap-2">
              {t('picture_send_palette')}
              <Select
                fieldSize="xs"
                value={profile}
                disabled={sending}
                onChange={(e) => setProfile(Number(e.target.value))}
                className="h-7 text-[length:inherit] w-auto"
              >
                {MCO_PALETTE_PROFILES.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </Select>
            </label>
          </div>

          {loadError && <p className="text-destructive">{loadError}</p>}
          {encoding && <p className="text-muted-foreground">{t('picture_send_encoding')}</p>}
          {encodeError && <p className="text-destructive">{encodeError}</p>}
          {picture && (
            <div className="flex items-center gap-3">
              <canvas
                ref={previewRef}
                aria-label={t('picture_send_preview')}
                className="h-32 w-32 rounded border border-border bg-white object-contain"
                style={{ imageRendering: 'pixelated' }}
              />
              <div className="space-y-1 text-xs text-muted-foreground">
                <div className="tabular-nums">
                  {t('picture_send_bytes', { size: picture.body.length, budget })}
                </div>
                <div className="tabular-nums">
                  {t('picture_send_dimensions', { width: picture.width, height: picture.height })}
                </div>
              </div>
            </div>
          )}
        </div>

        <DialogFooter className="gap-2">
          <Button type="button" variant="secondary" onClick={onClose} disabled={sending}>
            {t('common_cancel')}
          </Button>
          <Button
            type="button"
            onClick={() => void handleSend()}
            disabled={!picture || encoding || sending}
          >
            {sending ? t('common_sending') : t('common_send')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
