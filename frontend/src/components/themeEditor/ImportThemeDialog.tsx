import { useCallback, useId, useRef, useState } from 'react';
import { Camera, FolderOpen, ImageUp } from 'lucide-react';

import { useT } from '../../i18n';
import { THEME_SCHEMA } from '../../lib/themes/parseTheme';
import { firstTone, type ThemeDraft } from '../../lib/themes/themeDraft';
import {
  readSharedTheme,
  readThemeFile,
  THEME_CODE_PREFIX,
  type SharedTheme,
} from '../../lib/themes/themeFile';
import { scanQr } from '../../utils/communityQr';
import { CameraScanner } from '../CameraScanner';
import { Button } from '../ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../ui/dialog';
import { Label } from '../ui/label';
import { Textarea } from '../ui/textarea';
import { ImportPreview } from './ImportPreview';
import { useTryTheme } from './ThemeTrialBar';

const ERRORS: Record<(SharedTheme & { ok: false })['code'], string> = {
  'bad-code': 'theme_import_bad_code',
  'too-large': 'theme_file_too_large',
  'not-json': 'theme_file_not_a_theme',
  'too-deep': 'theme_file_not_a_theme',
  'not-a-theme': 'theme_file_not_a_theme',
  'no-version': 'theme_file_not_a_theme',
  'newer-version': 'theme_file_newer',
  'reserved-name': 'theme_file_reserved_name',
  'bad-value': 'theme_file_bad_value',
};
const KB = Math.floor(THEME_SCHEMA.limits.bytes / 1024);

interface ImportThemeDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Open the theme in the editor; false when the user keeps what is in there. */
  onEdit: (draft: ThemeDraft) => Promise<boolean>;
  /** The theme is on the page now. */
  onTry?: () => void;
}

/**
 * Bring in a theme that somebody shared. It is only looked at in here: it goes on the
 * page, or in the editor, when the user says so.
 */
export function ImportThemeDialog({ open, onOpenChange, onEdit, onTry }: ImportThemeDialogProps) {
  const t = useT();
  const id = useId();
  const tryTheme = useTryTheme();
  const [code, setCode] = useState('');
  const [found, setFound] = useState<(SharedTheme & { ok: true }) | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [scanning, setScanning] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const pictureInput = useRef<HTMLInputElement>(null);
  const latest = useRef(0);

  /** Show what `read` comes to, unless something newer came in meanwhile. */
  const look = useCallback(
    async (read: () => Promise<SharedTheme | string>, failed: string) => {
      const mine = ++latest.current;
      setError(null);
      const result = await read().catch(() => t(failed));
      if (mine !== latest.current) return;
      if (typeof result === 'string') setError(result);
      else if (result.ok) setFound(result);
      else {
        const { code, path } = result;
        setError(t(ERRORS[code], { path, kb: KB, prefix: THEME_CODE_PREFIX }));
      }
    },
    [t]
  );

  const reset = () => {
    latest.current += 1;
    setCode('');
    setFound(null);
    setError(null);
    setScanning(false);
  };
  const setOpen = (next: boolean) => {
    if (!next) reset();
    onOpenChange(next);
  };

  const onText = (text: string) => {
    setCode(text);
    if (text.trim()) void look(() => readSharedTheme(text), 'error_unknown');
    else reset();
  };
  const onPicture = async (picture: File) => {
    const text = await scanQr(picture);
    return text ? readSharedTheme(text) : t('community_scan_none');
  };
  const onScanned = useCallback(
    (text: string) => {
      setScanning(false);
      void look(() => readSharedTheme(text), 'error_unknown');
    },
    [look]
  );
  /** The file that was picked; the same one again is a change too. */
  const picked = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    return file;
  };

  const edit = async () => {
    if (!found) return;
    const { theme, ignored } = found;
    const leftOut = ignored.length > 0 ? ignored : undefined;
    if (await onEdit({ theme, tone: firstTone(theme), leftOut })) setOpen(false);
  };
  const tryIt = () => {
    if (!found) return;
    setOpen(false);
    onTry?.();
    tryTheme(found.theme);
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{t('theme_import_title')}</DialogTitle>
          <DialogDescription>{t('theme_import_description')}</DialogDescription>
        </DialogHeader>
        {found ? (
          <ImportPreview theme={found.theme} leftOut={found.ignored} />
        ) : (
          <div className="space-y-3">
            <div className="space-y-1">
              <Label htmlFor={`${id}-code`}>{t('theme_import_code')}</Label>
              <Textarea
                id={`${id}-code`}
                rows={4}
                value={code}
                spellCheck={false}
                placeholder={`${THEME_CODE_PREFIX}...`}
                className="font-mono text-xs break-all"
                onChange={(e) => onText(e.target.value)}
              />
            </div>
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" size="sm" onClick={() => fileInput.current?.click()}>
                <FolderOpen className="mr-1.5 h-4 w-4" aria-hidden />
                {t('theme_file_open')}
              </Button>
              <Button
                variant="outline"
                size="sm"
                aria-pressed={scanning}
                onClick={() => setScanning((on) => !on)}
              >
                <Camera className="mr-1.5 h-4 w-4" aria-hidden />
                {t('community_scan_camera')}
              </Button>
              <Button variant="outline" size="sm" onClick={() => pictureInput.current?.click()}>
                <ImageUp className="mr-1.5 h-4 w-4" aria-hidden />
                {t('community_scan_image')}
              </Button>
              <input
                ref={fileInput}
                type="file"
                accept=".json,.txt,application/json,text/plain"
                aria-label={t('theme_file_open')}
                hidden
                onChange={(e) => {
                  const file = picked(e);
                  if (file) void look(() => readThemeFile(file), 'theme_file_failed');
                }}
              />
              <input
                ref={pictureInput}
                type="file"
                accept="image/*"
                aria-label={t('community_scan_image')}
                hidden
                onChange={(e) => {
                  const file = picked(e);
                  if (file) void look(() => onPicture(file), 'community_scan_failed');
                }}
              />
            </div>
            {scanning && (
              <CameraScanner dense onResult={onScanned} onClose={() => setScanning(false)} />
            )}
          </div>
        )}
        {error && (
          <p role="alert" className="text-sm break-words text-destructive">
            {error}
          </p>
        )}
        <DialogFooter className="flex-wrap gap-2">
          {found ? (
            <>
              <Button variant="ghost" onClick={reset}>
                {t('theme_import_other')}
              </Button>
              <Button variant="outline" onClick={() => void edit()}>
                {t('theme_import_edit')}
              </Button>
              <Button onClick={tryIt}>{t('theme_import_try')}</Button>
            </>
          ) : (
            <Button variant="outline" onClick={() => setOpen(false)}>
              {t('common_cancel')}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
