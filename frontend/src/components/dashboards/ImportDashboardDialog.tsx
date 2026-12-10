import { useRef, useState } from 'react';
import { api } from '../../api';
import { useT } from '../../i18n';
import { notifyDashboardsChanged } from '../../lib/dashboards/events';
import {
  TEXT_CODE_PREFIX,
  decodeTextCode,
  parseImport,
  type ParsedImport,
} from '../../lib/dashboards/shareFormat';
import type { Dashboard } from '../../types';
import { Button } from '../ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../ui/dialog';
import { toast } from '../ui/sonner';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../ui/tabs';
import { Textarea } from '../ui/textarea';

type Source = 'file' | 'code';

interface ImportDashboardDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onImported: (dashboard: Dashboard) => void;
}

/** A text code or plain JSON, decoded and checked. Never throws. */
async function readImport(text: string): Promise<ParsedImport> {
  const trimmed = text.trim();
  let json: unknown;
  try {
    json = trimmed.startsWith(TEXT_CODE_PREFIX)
      ? await decodeTextCode(trimmed)
      : (JSON.parse(trimmed) as unknown);
  } catch {
    return { ok: false, errorKey: 'dashboards_import_error_invalid' };
  }
  return parseImport(json);
}

/** Import a dashboard from a `.json` file or a text code. Creates a new dashboard. */
export function ImportDashboardDialog({
  open,
  onOpenChange,
  onImported,
}: ImportDashboardDialogProps) {
  const t = useT();
  const [source, setSource] = useState<Source>('file');
  const [code, setCode] = useState('');
  const [result, setResult] = useState<ParsedImport | null>(null);
  const [busy, setBusy] = useState(false);
  const seq = useRef(0);

  const reset = () => {
    seq.current += 1;
    setCode('');
    setResult(null);
    setBusy(false);
  };

  const check = (text: string) => {
    const run = ++seq.current;
    if (!text.trim()) {
      setResult(null);
      return;
    }
    void readImport(text).then((parsed) => {
      if (run === seq.current) setResult(parsed);
    });
  };

  const onFile = (file: File | undefined) => {
    if (!file) return;
    file
      .text()
      .then(check, () => setResult({ ok: false, errorKey: 'dashboards_import_error_invalid' }));
  };

  const doImport = async () => {
    if (!result?.ok) return;
    setBusy(true);
    try {
      const created = await api.createDashboard(result.name, result.doc);
      notifyDashboardsChanged();
      reset();
      onOpenChange(false);
      onImported(created);
    } catch (err) {
      toast.error(t('dashboards_create_failed'), {
        description: err instanceof Error ? err.message : String(err),
      });
      setBusy(false);
    }
  };

  const chooseSource = (next: Source) => {
    if (next === source) return;
    setSource(next);
    reset();
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) reset();
        onOpenChange(next);
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('dashboards_import_title')}</DialogTitle>
          <DialogDescription>{t('dashboards_import_description')}</DialogDescription>
        </DialogHeader>
        <Tabs value={source} onValueChange={(value) => chooseSource(value as Source)}>
          <TabsList aria-label={t('dashboards_import_title')}>
            {/* Radix selects on mousedown and keys; a plain click selects too. */}
            <TabsTrigger value="file" onClick={() => chooseSource('file')}>
              {t('dashboards_import_tab_file')}
            </TabsTrigger>
            <TabsTrigger value="code" onClick={() => chooseSource('code')}>
              {t('dashboards_import_tab_code')}
            </TabsTrigger>
          </TabsList>
          <TabsContent value={source}>
            {source === 'file' ? (
              <input
                type="file"
                accept=".json,application/json"
                aria-label={t('dashboards_import_file_label')}
                onChange={(e) => onFile(e.target.files?.[0])}
                className="block w-full text-sm"
              />
            ) : (
              <Textarea
                value={code}
                rows={6}
                aria-label={t('dashboards_import_code_label')}
                placeholder={t('dashboards_import_code_placeholder')}
                onChange={(e) => {
                  setCode(e.target.value);
                  check(e.target.value);
                }}
                className="break-all font-mono text-xs"
              />
            )}
          </TabsContent>
        </Tabs>
        {result &&
          (result.ok ? (
            <p className="text-sm">
              {t('dashboards_import_preview', {
                name: result.name,
                count: result.doc.cards.length,
              })}
            </p>
          ) : (
            <p className="text-sm text-destructive" role="alert">
              {t(result.errorKey)}
            </p>
          ))}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            {t('dashboards_cancel')}
          </Button>
          <Button type="button" onClick={doImport} disabled={!result?.ok || busy}>
            {t('dashboards_import_confirm')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
