import { useEffect, useId, useState } from 'react';
import { Copy, Download, QrCode } from 'lucide-react';

import { useT } from '../../i18n';
import type { MadeTheme } from '../../lib/themes/parseTheme';
import { saveThemeFile, THEME_QR_MAX, themeCode, themeFileName } from '../../lib/themes/themeFile';
import { copyText } from '../../utils/clipboard';
import { qrSvgDataUrl, renderQrPng } from '../../utils/communityQr';
import { downloadBlob } from '../../utils/download';
import { Button } from '../ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '../ui/dialog';
import { Label } from '../ui/label';
import { toast } from '../ui/sonner';
import { Textarea } from '../ui/textarea';

interface ShareThemeDialogProps {
  /** Null: closed. */
  theme: MadeTheme | null;
  onClose: () => void;
}

/** A theme as a file, a text code and a QR code, all made in this browser. */
export function ShareThemeDialog({ theme, onClose }: ShareThemeDialogProps) {
  return (
    <Dialog open={!!theme} onOpenChange={(open) => !open && onClose()}>
      {theme && <ShareTheme theme={theme} />}
    </Dialog>
  );
}

function ShareTheme({ theme }: { theme: MadeTheme }) {
  const t = useT();
  const id = useId();
  /** Null when this browser cannot make one. */
  const [code, setCode] = useState<string | null>('');

  useEffect(() => {
    let current = true;
    themeCode(theme).then(
      (made) => current && setCode(made),
      () => current && setCode(null)
    );
    return () => {
      current = false;
    };
  }, [theme]);

  const copy = (text: string) =>
    copyText(text).then(
      () => toast.success(t('theme_share_copied')),
      () => toast.error(t('theme_share_copy_failed'))
    );
  const saveQr = (text: string) =>
    renderQrPng(text, 8, 'L').then(
      (blob) => downloadBlob(blob, `${themeFileName(theme)}-qr.png`),
      () => toast.error(t('channel_share_save_failed'))
    );

  return (
    <DialogContent className="max-h-[90dvh] overflow-y-auto">
      <DialogHeader>
        <DialogTitle className="break-words">
          {t('theme_share_title', { name: theme.name })}
        </DialogTitle>
        <DialogDescription>{t('theme_share_description')}</DialogDescription>
      </DialogHeader>
      <div>
        <Button variant="outline" size="sm" onClick={() => saveThemeFile(theme)}>
          <Download className="mr-1.5 h-4 w-4" aria-hidden />
          {t('theme_share_file')}
        </Button>
      </div>
      {code === null ? (
        <p className="text-sm text-muted-foreground">{t('theme_share_no_code')}</p>
      ) : (
        <>
          <div className="space-y-2">
            <Label htmlFor={`${id}-code`}>{t('theme_import_code')}</Label>
            <Textarea
              id={`${id}-code`}
              readOnly
              rows={3}
              value={code}
              className="font-mono text-xs break-all"
              onFocus={(e) => e.target.select()}
            />
            <Button variant="outline" size="sm" disabled={!code} onClick={() => void copy(code)}>
              <Copy className="mr-1.5 h-4 w-4" aria-hidden />
              {t('theme_share_copy')}
            </Button>
          </div>
          {code.length > THEME_QR_MAX ? (
            <p className="text-sm text-muted-foreground">{t('theme_share_no_qr')}</p>
          ) : (
            code && (
              <div className="space-y-2">
                <img
                  src={qrSvgDataUrl(code, 'L')}
                  alt={t('theme_share_qr_alt', { name: theme.name })}
                  className="w-full max-w-96"
                />
                <Button variant="outline" size="sm" onClick={() => void saveQr(code)}>
                  <QrCode className="mr-1.5 h-4 w-4" aria-hidden />
                  {t('channel_share_save_qr')}
                </Button>
              </div>
            )
          )}
        </>
      )}
    </DialogContent>
  );
}
