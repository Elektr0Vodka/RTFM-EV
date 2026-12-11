import { ChevronDown, ChevronUp } from 'lucide-react';

import { useT } from '../../i18n';
import type { SourceKey } from '../../lib/wordlistLayout';
import { Checkbox } from '../ui/checkbox';
import { Button } from '../ui/button';

export interface ListRow {
  key: SourceKey;
  label: string;
  note?: string;
  /** Number of words, when known. */
  count?: number;
  on: boolean;
  /** Set for a stored list (uploaded or learned): can be deleted and edited. */
  customId?: number;
}

const smallButton =
  'px-2 py-0.5 text-xs rounded border border-border bg-muted hover:bg-accent disabled:opacity-40 disabled:cursor-not-allowed';

/**
 * The Channel Finder's wordlists: switch each on or off, see how many words it
 * has, put them in the order they are tried, view or edit the words, download
 * them, and upload a new list.
 */
export function FinderListsPanel({
  rows,
  onToggle,
  onAll,
  onMove,
  onView,
  onDownload,
  onDownloadMerged,
  mergedCount,
  onDelete,
  onUpload,
}: {
  rows: ListRow[];
  onToggle: (key: SourceKey, on: boolean) => void;
  onAll: (on: boolean) => void;
  onMove: (key: SourceKey, direction: -1 | 1) => void;
  onView: (row: ListRow) => void;
  onDownload: (row: ListRow) => void;
  onDownloadMerged: () => void;
  mergedCount: number | null;
  onDelete: (id: number) => void;
  onUpload: (name: string, file: File) => void;
}) {
  const t = useT();
  return (
    <div className="rounded border border-border bg-muted/40 p-3 space-y-2">
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <button type="button" className={smallButton} onClick={() => onAll(true)}>
          {t('cracker_lists_all')}
        </button>
        <button type="button" className={smallButton} onClick={() => onAll(false)}>
          {t('cracker_lists_none')}
        </button>
        <button
          type="button"
          className={smallButton}
          disabled={!mergedCount}
          onClick={onDownloadMerged}
        >
          {t('cracker_lists_download_merged', { count: mergedCount ?? 0 })}
        </button>
        <span className="text-muted-foreground">{t('cracker_lists_order_help')}</span>
      </div>
      <ol className="space-y-1">
        {rows.map((row, index) => (
          <li key={row.key} className="flex flex-wrap items-center justify-between gap-2">
            <label className="flex items-center gap-2 text-sm text-muted-foreground cursor-pointer">
              <Checkbox
                size="sm"
                checked={row.on}
                onChange={(e) => onToggle(row.key, e.target.checked)}
              />
              {row.label}
              {row.count !== undefined && (
                <span className="text-xs text-muted-foreground">
                  {t('cracker_wordlist_entries', { count: row.count })}
                </span>
              )}
              {row.note && <span className="text-xs text-muted-foreground">({row.note})</span>}
            </label>
            <span className="flex items-center gap-1">
              <button
                type="button"
                className={smallButton}
                aria-label={t('cracker_lists_move_up', { name: row.label })}
                disabled={index === 0}
                onClick={() => onMove(row.key, -1)}
              >
                <ChevronUp className="h-3 w-3" aria-hidden />
              </button>
              <button
                type="button"
                className={smallButton}
                aria-label={t('cracker_lists_move_down', { name: row.label })}
                disabled={index === rows.length - 1}
                onClick={() => onMove(row.key, 1)}
              >
                <ChevronDown className="h-3 w-3" aria-hidden />
              </button>
              <button
                type="button"
                className={smallButton}
                aria-label={t('cracker_lists_view_named', { name: row.label })}
                onClick={() => onView(row)}
              >
                {row.customId !== undefined ? t('cracker_lists_edit') : t('cracker_lists_view')}
              </button>
              <button
                type="button"
                className={smallButton}
                aria-label={t('cracker_lists_download_named', { name: row.label })}
                onClick={() => onDownload(row)}
              >
                {t('cracker_list_download')}
              </button>
              {row.customId !== undefined && (
                <Button
                  variant="link"
                  size="inline"
                  type="button"
                  className="text-xs text-destructive"
                  aria-label={t('cracker_lists_delete_named', { name: row.label })}
                  onClick={() => onDelete(row.customId as number)}
                >
                  {t('cracker_wordlist_delete')}
                </Button>
              )}
            </span>
          </li>
        ))}
      </ol>
      <form
        className="flex items-center gap-2 pt-1"
        onSubmit={(e) => {
          e.preventDefault();
          const form = e.currentTarget;
          const nameInput = form.elements.namedItem('wl-name') as HTMLInputElement;
          const fileInput = form.elements.namedItem('wl-file') as HTMLInputElement;
          const file = fileInput.files?.[0];
          if (!nameInput.value.trim() || !file) return;
          onUpload(nameInput.value.trim(), file);
          form.reset();
        }}
      >
        <input
          aria-label={t('cracker_wordlist_upload_name_placeholder')}
          name="wl-name"
          type="text"
          placeholder={t('cracker_wordlist_upload_name_placeholder')}
          className="w-32 px-2 py-1 text-sm bg-muted border border-border rounded"
        />
        <input
          aria-label={t('cracker_wordlist_file_aria')}
          name="wl-file"
          type="file"
          accept=".txt,text/plain"
          className="text-xs text-muted-foreground"
        />
        <Button
          variant="outline"
          size="xs"
          type="submit"
          className="text-sm rounded border-border bg-muted font-normal"
        >
          {t('cracker_wordlist_upload_label')}
        </Button>
      </form>
    </div>
  );
}
