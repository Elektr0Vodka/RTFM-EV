import { useEffect, useMemo, useState } from 'react';

import { api } from '../../api';
import { useT } from '../../i18n';
import { downloadWordlist } from '../../lib/wordlistLayout';
import { splitChannelNames } from '../../utils/channelNameList';
import { Button } from '../ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '../ui/dialog';
import { Input } from '../ui/input';
import { toast } from '../ui/sonner';
import { Textarea } from '../ui/textarea';
import { Checkbox } from '../ui/checkbox';

const SHOWN_LIMIT = 500;

function errorText(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

export interface WordlistView {
  title: string;
  /** File name for a download, without .txt. */
  fileName: string;
  loadWords: () => Promise<string[]>;
  /** Set for a stored (uploaded or learned) list: words can be added and removed. */
  editableId?: number;
}

/**
 * See the words of one Channel Finder list, search them and download them.
 * A stored list can also be edited: add words, remove the ones you tick.
 */
export function WordlistWordsDialog({
  view,
  onClose,
  onChanged,
}: {
  view: WordlistView | null;
  onClose: () => void;
  /** A stored list changed. */
  onChanged?: (wordlistId: number) => void;
}) {
  const t = useT();
  const [words, setWords] = useState<string[] | null>(null);
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const [addText, setAddText] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!view) return;
    let cancelled = false;
    setWords(null);
    setSearch('');
    setSelected(new Set());
    setAddText('');
    view
      .loadWords()
      .then((loaded) => {
        if (!cancelled) setWords(loaded);
      })
      .catch((err) => {
        if (!cancelled) {
          setWords([]);
          toast.error(t('cracker_list_load_failed'), { description: errorText(err) });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [view, t]);

  const matches = useMemo(() => {
    if (!words) return [];
    const needle = search.trim().toLowerCase();
    return needle ? words.filter((w) => w.toLowerCase().includes(needle)) : words;
  }, [words, search]);
  const shown = matches.slice(0, SHOWN_LIMIT);
  const editableId = view?.editableId;

  const reload = async () => {
    if (!view) return;
    setWords(await view.loadWords());
    setSelected(new Set());
  };

  const addWords = async () => {
    if (editableId === undefined) return;
    // Not on spaces: a channel name can hold them.
    const list = splitChannelNames(addText);
    if (list.length === 0) return;
    setBusy(true);
    try {
      const result = await api.addWordlistWords(editableId, list);
      toast.success(t('cracker_list_words_added', { count: result.changed }));
      setAddText('');
      await reload();
      onChanged?.(editableId);
    } catch (err) {
      toast.error(t('cracker_list_edit_failed'), { description: errorText(err) });
    } finally {
      setBusy(false);
    }
  };

  const removeSelected = async () => {
    if (editableId === undefined || selected.size === 0) return;
    setBusy(true);
    try {
      const result = await api.removeWordlistWords(editableId, [...selected]);
      toast.success(t('cracker_list_words_removed', { count: result.changed }));
      await reload();
      onChanged?.(editableId);
    } catch (err) {
      toast.error(t('cracker_list_edit_failed'), { description: errorText(err) });
    } finally {
      setBusy(false);
    }
  };

  const toggle = (word: string) => {
    const next = new Set(selected);
    if (next.has(word)) next.delete(word);
    else next.add(word);
    setSelected(next);
  };

  return (
    <Dialog open={view !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent size="xl" className="max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{view?.title ?? ''}</DialogTitle>
          <DialogDescription>
            {words === null
              ? t('cracker_list_loading')
              : t('cracker_list_count', { count: words.length })}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <Input
              aria-label={t('cracker_list_search')}
              placeholder={t('cracker_list_search')}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="h-8 w-56"
            />
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={!words || words.length === 0}
              onClick={() => view && words && downloadWordlist(`${view.fileName}.txt`, words)}
            >
              {t('cracker_list_download')}
            </Button>
            <span className="text-xs text-muted-foreground">
              {matches.length > SHOWN_LIMIT
                ? t('cracker_list_shown_first', { shown: SHOWN_LIMIT, total: matches.length })
                : t('cracker_list_matches', { count: matches.length })}
            </span>
          </div>
          <div className="max-h-72 overflow-auto rounded border border-border p-1">
            {shown.length === 0 ? (
              <p className="p-2 text-sm text-muted-foreground">{t('cracker_list_no_words')}</p>
            ) : (
              <ul className="grid grid-cols-2 sm:grid-cols-3 gap-x-3 text-sm font-mono">
                {shown.map((word) => (
                  <li key={word} className="flex items-center gap-1 truncate">
                    {editableId !== undefined && (
                      <Checkbox
                        size="sm"
                        aria-label={word}
                        checked={selected.has(word)}
                        onChange={() => toggle(word)}
                      />
                    )}
                    <span className="truncate">{word}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
          {editableId !== undefined && (
            <div className="space-y-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={busy || selected.size === 0}
                onClick={() => void removeSelected()}
              >
                {t('cracker_list_remove_selected', { count: selected.size })}
              </Button>
              <Textarea
                fieldSize="sm"
                aria-label={t('cracker_list_add_label')}
                placeholder={t('cracker_list_add_placeholder')}
                value={addText}
                onChange={(e) => setAddText(e.target.value)}
                rows={3}
                className="font-mono"
              />
              <Button
                type="button"
                size="sm"
                disabled={busy || addText.trim() === ''}
                onClick={() => void addWords()}
              >
                {t('cracker_list_add_button')}
              </Button>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
