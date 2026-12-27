import { useEffect, useRef, useState } from 'react';

import { useT } from '../i18n';
import { scanQr } from '../utils/communityQr';
import { Button } from './ui/button';

const SCAN_INTERVAL_MS = 350;

/** The camera with a QR code reader: `onResult` gets the text of every code it sees. */
export function CameraScanner({
  onResult,
  onClose,
  dense = false,
}: {
  onResult: (text: string) => void;
  onClose: () => void;
  /** For a code with many modules: ask for a sharp picture. */
  dense?: boolean;
}) {
  const t = useT();
  const videoRef = useRef<HTMLVideoElement>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let stream: MediaStream | null = null;
    let timer: number | undefined;
    let stopped = false;
    let busy = false;
    const canvas = document.createElement('canvas');

    const tick = async () => {
      const video = videoRef.current;
      if (stopped || busy || !video || video.readyState < 2 || !video.videoWidth) return;
      busy = true;
      try {
        canvas.width = video.videoWidth;
        canvas.height = video.videoHeight;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) return;
        ctx.drawImage(video, 0, 0);
        const text = await scanQr(ctx.getImageData(0, 0, canvas.width, canvas.height));
        if (text && !stopped) onResult(text);
      } catch {
        // A frame that fails to decode is normal; keep scanning.
      } finally {
        busy = false;
      }
    };

    if (!navigator.mediaDevices?.getUserMedia) {
      setError(t('community_camera_unavailable'));
      return;
    }
    navigator.mediaDevices
      .getUserMedia({
        video: {
          facingMode: 'environment',
          ...(dense && { width: { ideal: 1920 }, height: { ideal: 1080 } }),
        },
        audio: false,
      })
      .then((s) => {
        if (stopped) {
          s.getTracks().forEach((track) => track.stop());
          return;
        }
        stream = s;
        if (videoRef.current) {
          videoRef.current.srcObject = s;
          void videoRef.current.play().catch(() => undefined);
        }
        timer = window.setInterval(() => void tick(), SCAN_INTERVAL_MS);
      })
      .catch(() => setError(t('community_camera_denied')));

    return () => {
      stopped = true;
      if (timer !== undefined) window.clearInterval(timer);
      stream?.getTracks().forEach((track) => track.stop());
    };
  }, [onResult, dense, t]);

  return (
    <div className="space-y-2 rounded-md border border-border/70 p-2">
      {error ? (
        <p className="text-xs text-destructive">{error}</p>
      ) : (
        <video
          ref={videoRef}
          className="w-full max-h-64 rounded bg-black object-contain"
          muted
          playsInline
          aria-label={t('community_camera_aria')}
        />
      )}
      <Button type="button" variant="outline" size="sm" onClick={onClose}>
        {t('community_camera_stop')}
      </Button>
    </div>
  );
}
