// Screenshots for a report. They stay in this browser: a new-issue link cannot
// carry an image and RTFM-EV uploads nothing, so the user pastes or drags them
// into the issue. They are gone when the dialog closes.
import { useCallback, useEffect, useRef, useState } from 'react';

import { useT } from '../../i18n';
import { Button } from '../ui/button';
import { toast } from '../ui/sonner';

export interface Screenshot {
  id: number;
  blob: Blob;
  url: string;
}

let nextId = 0;

export function useScreenshots() {
  const [shots, setShots] = useState<Screenshot[]>([]);
  const shotsRef = useRef(shots);
  shotsRef.current = shots;

  useEffect(() => () => shotsRef.current.forEach((s) => URL.revokeObjectURL(s.url)), []);

  const add = useCallback((files: Iterable<Blob>) => {
    const added = [...files]
      .filter((f) => f.type.startsWith('image/'))
      .map((blob) => ({ id: ++nextId, blob, url: URL.createObjectURL(blob) }));
    if (added.length) setShots((current) => [...current, ...added]);
  }, []);
  const remove = (shot: Screenshot) => {
    URL.revokeObjectURL(shot.url);
    setShots((current) => current.filter((s) => s.id !== shot.id));
  };
  return { shots, add, remove };
}

const CAPTURE_ATTR = 'data-capturing';

/** One frame of what the user picks in the browser's screen share prompt. */
async function captureScreen(): Promise<Blob> {
  // Hides everything marked data-capture-hide (this dialog) from the frame.
  document.documentElement.setAttribute(CAPTURE_ATTR, '');
  let stream: MediaStream | undefined;
  try {
    stream = await navigator.mediaDevices.getDisplayMedia({ video: true });
    const video = document.createElement('video');
    video.srcObject = stream;
    video.muted = true;
    await video.play();
    // The share prompt has to close and the page repaint without the dialog.
    await new Promise((resolve) => setTimeout(resolve, 400));
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    canvas.getContext('2d')!.drawImage(video, 0, 0);
    return await canvasToPng(canvas);
  } finally {
    stream?.getTracks().forEach((track) => track.stop());
    document.documentElement.removeAttribute(CAPTURE_ATTR);
  }
}

function canvasToPng(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('empty'))), 'image/png')
  );
}

/** Clipboards only take PNG images. */
async function asPng(blob: Blob): Promise<Blob> {
  if (blob.type === 'image/png') return blob;
  const bitmap = await createImageBitmap(blob);
  const canvas = document.createElement('canvas');
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0);
  return canvasToPng(canvas);
}

export function ScreenshotAttach({
  shots,
  add,
  remove,
}: {
  shots: Screenshot[];
  add: (files: Iterable<Blob>) => void;
  remove: (shot: Screenshot) => void;
}) {
  const t = useT();
  const inputRef = useRef<HTMLInputElement>(null);
  // Both only exist on https or localhost; on plain http they are not offered.
  const canCapture = typeof navigator.mediaDevices?.getDisplayMedia === 'function';
  const canCopyImage =
    typeof ClipboardItem === 'function' && typeof navigator.clipboard?.write === 'function';

  const capture = () => {
    captureScreen().then(
      (blob) => add([blob]),
      () => {} // Cancelled in the browser prompt.
    );
  };

  const copyImage = (shot: Screenshot) => {
    // The promise goes into the item so the click still counts as user activation.
    navigator.clipboard.write([new ClipboardItem({ 'image/png': asPng(shot.blob) })]).then(
      () => toast.success(t('report_shot_copied')),
      () => toast.error(t('report_shot_copy_failed'))
    );
  };

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm font-medium">{t('report_shot_title')}</span>
        <input
          ref={inputRef}
          type="file"
          accept="image/*"
          multiple
          className="hidden"
          data-testid="screenshot-file"
          onChange={(e) => {
            add(e.target.files ?? []);
            e.target.value = '';
          }}
        />
        <Button type="button" variant="outline" size="sm" onClick={() => inputRef.current?.click()}>
          {t('report_shot_add')}
        </Button>
        {canCapture && (
          <Button type="button" variant="outline" size="sm" onClick={capture}>
            {t('report_shot_capture')}
          </Button>
        )}
      </div>
      <p className="text-xs text-muted-foreground">{t('report_shot_help')}</p>
      {shots.length > 0 && (
        <>
          <p className="text-xs font-medium text-warning">{t('report_shot_warning')}</p>
          <ul className="space-y-2">
            {shots.map((shot, index) => {
              const number = index + 1;
              const extension = shot.blob.type.split('/')[1]?.split('+')[0] || 'png';
              return (
                <li key={shot.id} className="space-y-1 rounded-md border border-border p-2">
                  <img
                    src={shot.url}
                    alt={t('report_shot_alt', { number })}
                    className="max-h-48 max-w-full rounded"
                  />
                  <div className="flex flex-wrap gap-2">
                    {canCopyImage && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => copyImage(shot)}
                      >
                        {t('report_shot_copy')}
                      </Button>
                    )}
                    <Button asChild variant="outline" size="sm">
                      <a href={shot.url} download={`rtfm-ev-screenshot-${number}.${extension}`}>
                        {t('settings_diag_download')}
                      </a>
                    </Button>
                    <Button type="button" variant="ghost" size="sm" onClick={() => remove(shot)}>
                      {t('report_shot_remove')}
                    </Button>
                  </div>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </div>
  );
}
