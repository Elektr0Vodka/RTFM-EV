import { useCallback, useEffect, useMemo, useState } from 'react';
import { Trash2 } from 'lucide-react';
import { api } from '../../api';
import { Button } from '../ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '../ui/dialog';
import { toast } from '../ui/sonner';
import { useT } from '../../i18n';
import type {
  PartialNodeResolution,
  PartialResolutionPreview,
  PartialResolutionApplyItem,
  PartialResolutionProposal,
} from '../../types';
import { Select } from '../ui/select';
import { Checkbox } from '../ui/checkbox';

// A row is pre-selected when its best candidate sits within this many km of the
// prefix's located path-neighbours (a close, likely-correct match).
const AUTO_CHECK_WITHIN_KM = 15;

function shouldAutoCheck(r: PartialResolutionProposal): boolean {
  if (r.candidate_count === 1) return true;
  const best = r.candidates[0];
  return best?.distance_km != null && best.distance_km <= AUTO_CHECK_WITHIN_KM;
}

interface PartialNodeSyncModalProps {
  open: boolean;
  onClose: () => void;
}

/**
 * Reviews soft resolutions for partial nodes (prefix-only placeholder contacts
 * and hop hashes seen in paths) matched against the external-map cache. Nothing
 * is persisted until the user confirms the checked rows with Apply. Soft links
 * applied earlier are listed below the proposals and can be removed one by one.
 */
export function PartialNodeSyncModal({ open, onClose }: PartialNodeSyncModalProps) {
  const t = useT();
  const [loading, setLoading] = useState(false);
  const [preview, setPreview] = useState<PartialResolutionPreview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const [chosen, setChosen] = useState<Record<string, number>>({});
  const [applying, setApplying] = useState(false);
  const [applied, setApplied] = useState<PartialNodeResolution[] | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setApplied(null);
    api
      .listPartialResolutions()
      .then((rows) => {
        if (!cancelled) setApplied(rows);
      })
      .catch(() => {
        if (!cancelled) setApplied([]);
      });
    return () => {
      cancelled = true;
    };
  }, [open]);

  const handleRemoveApplied = async (prefixHex: string) => {
    setRemoving(prefixHex);
    try {
      await api.deletePartialResolution(prefixHex);
      setApplied((prev) => prev?.filter((r) => r.prefix_hex !== prefixHex) ?? prev);
      toast.success(t('partial_sync_resolved_cleared'));
    } catch (err) {
      toast.error(t('partial_sync_applied_remove_failed'), {
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setRemoving(null);
    }
  };

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    setPreview(null);
    api
      .previewPartialResolutions()
      .then((res) => {
        if (cancelled) return;
        setPreview(res);
        // Default: check a row when it is unambiguous (single candidate) or its
        // best candidate sits within AUTO_CHECK_WITHIN_KM of the path neighbours.
        // Other ambiguous rows stay opt-in.
        setChecked(new Set(res.resolutions.filter(shouldAutoCheck).map((r) => r.prefix_hex)));
        setChosen({});
      })
      .catch((err) => {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : String(err));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open]);

  const seenAsLabel = useCallback(
    (seenAs: string) => {
      if (seenAs === 'both') return t('partial_sync_seen_both');
      if (seenAs === 'path') return t('partial_sync_seen_path');
      return t('partial_sync_seen_placeholder');
    },
    [t]
  );

  const toggle = (prefix: string) => {
    setChecked((prev) => {
      const next = new Set(prev);
      if (next.has(prefix)) next.delete(prefix);
      else next.add(prefix);
      return next;
    });
  };

  const selections: PartialResolutionApplyItem[] = useMemo(() => {
    if (!preview) return [];
    const items: PartialResolutionApplyItem[] = [];
    for (const r of preview.resolutions) {
      if (!checked.has(r.prefix_hex)) continue;
      const candidate = r.candidates[chosen[r.prefix_hex] ?? 0];
      if (!candidate) continue;
      items.push({
        prefix_hex: r.prefix_hex,
        resolved_pubkey: candidate.pubkey,
        resolved_name: candidate.name,
        confidence: candidate.confidence,
        candidate_count: r.candidate_count,
      });
    }
    return items;
  }, [preview, checked, chosen]);

  const handleApply = async () => {
    if (selections.length === 0) return;
    setApplying(true);
    try {
      const res = await api.applyPartialResolutions(selections);
      const skipped = (preview?.resolutions.length ?? 0) - res.applied;
      toast.success(t('partial_sync_toast_applied', { count: res.applied, skipped }));
      onClose();
    } catch (err) {
      toast.error(t('partial_sync_toast_failed'), {
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setApplying(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(isOpen) => !isOpen && onClose()}>
      <DialogContent className="sm:max-w-2xl max-h-[85dvh] flex flex-col">
        <DialogHeader>
          <DialogTitle>{t('partial_sync_title')}</DialogTitle>
          <DialogDescription>{t('partial_sync_description')}</DialogDescription>
        </DialogHeader>

        {loading && (
          <div className="p-4 text-center text-sm text-muted-foreground">
            {t('partial_sync_loading')}
          </div>
        )}

        {!loading && error && <div className="p-4 text-center text-sm text-warning">{error}</div>}

        {!loading && !error && preview && preview.reason && (
          <div className="p-4 text-center text-sm text-muted-foreground">{preview.reason}</div>
        )}

        {!loading && !error && preview && !preview.reason && (
          <>
            {preview.resolutions.length === 0 ? (
              <div className="p-4 text-center text-sm text-muted-foreground">
                {t('partial_sync_no_proposals')}
              </div>
            ) : (
              <div className="flex-1 overflow-y-auto min-h-0 border border-border rounded-md divide-y divide-border">
                {preview.resolutions.map((r) => {
                  const candidate = r.candidates[chosen[r.prefix_hex] ?? 0];
                  return (
                    <div key={r.prefix_hex} className="flex items-start gap-3 p-3">
                      <Checkbox
                        size="sm"
                        aria-label={t('a11y_select_item', { name: r.prefix_hex })}
                        className="mt-1"
                        checked={checked.has(r.prefix_hex)}
                        onCheckedChange={() => toggle(r.prefix_hex)}
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <code className="font-mono text-xs text-muted-foreground">
                            {r.prefix_hex}
                          </code>
                          <span className="text-[0.625rem] uppercase tracking-wider text-muted-foreground">
                            {seenAsLabel(r.seen_as)}
                          </span>
                          {candidate && (
                            <span className="text-[0.6875rem] text-muted-foreground">
                              {t('partial_sync_confidence', {
                                value: Math.round(candidate.confidence * 100),
                              })}
                            </span>
                          )}
                        </div>
                        {r.candidate_count > 1 ? (
                          <Select
                            fieldSize="xs"
                            aria-label={t('partial_sync_candidate_aria', { prefix: r.prefix_hex })}
                            value={chosen[r.prefix_hex] ?? 0}
                            onChange={(e) =>
                              setChosen((prev) => ({
                                ...prev,
                                [r.prefix_hex]: Number(e.target.value),
                              }))
                            }
                            className="mt-1 block text-sm"
                          >
                            {r.candidates.map((c, i) => (
                              <option key={c.pubkey} value={i}>
                                {(c.name || c.pubkey.slice(0, 12)) +
                                  (c.distance_km != null
                                    ? ` · ${t('partial_sync_distance_km', { km: c.distance_km })}`
                                    : '')}
                              </option>
                            ))}
                          </Select>
                        ) : (
                          candidate && (
                            <div className="mt-0.5 text-sm">
                              <span className="font-medium">
                                {candidate.name || candidate.pubkey.slice(0, 12)}
                              </span>
                              <span className="ml-2 font-mono text-xs text-muted-foreground">
                                {candidate.pubkey.slice(0, 16)}
                              </span>
                            </div>
                          )
                        )}
                        {r.candidate_count > 1 && (
                          <div className="mt-0.5 text-[0.6875rem] text-muted-foreground">
                            {t('partial_sync_candidate_count', { count: r.candidate_count })}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {preview.unmatched.length > 0 && (
              <details className="text-xs text-muted-foreground">
                <summary className="cursor-pointer">
                  {t('partial_sync_unmatched', { count: preview.unmatched.length })}
                </summary>
                <div className="mt-1 font-mono break-all">{preview.unmatched.join(', ')}</div>
              </details>
            )}
          </>
        )}

        {applied !== null && (
          <details className="text-xs text-muted-foreground">
            <summary className="cursor-pointer">
              {t('partial_sync_applied_heading', { count: applied.length })}
            </summary>
            <p className="mt-1">{t('partial_sync_applied_desc')}</p>
            {applied.length === 0 ? (
              <p className="mt-1">{t('partial_sync_applied_none')}</p>
            ) : (
              <div className="mt-1 max-h-48 overflow-y-auto border border-border rounded-md divide-y divide-border">
                {applied.map((r) => (
                  <div key={r.prefix_hex} className="flex items-center gap-2 px-2 py-1.5">
                    <code className="font-mono text-muted-foreground">{r.prefix_hex}</code>
                    <span className="min-w-0 flex-1 truncate text-sm text-foreground">
                      {r.resolved_name || r.resolved_pubkey.slice(0, 12)}
                      <span className="ml-2 font-mono text-xs text-muted-foreground">
                        {r.resolved_pubkey.slice(0, 16)}
                      </span>
                    </span>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="h-7 w-7 shrink-0"
                      onClick={() => handleRemoveApplied(r.prefix_hex)}
                      disabled={removing !== null}
                      aria-label={t('partial_sync_applied_remove', { prefix: r.prefix_hex })}
                      title={t('partial_sync_applied_remove', { prefix: r.prefix_hex })}
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </Button>
                  </div>
                ))}
              </div>
            )}
          </details>
        )}

        {!loading && !error && preview && !preview.reason && (
          <>
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="secondary" onClick={onClose} disabled={applying}>
                {t('common_cancel')}
              </Button>
              <Button onClick={handleApply} disabled={applying || selections.length === 0}>
                {applying
                  ? t('partial_sync_apply_button_loading')
                  : t('partial_sync_apply_button', { count: selections.length })}
              </Button>
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
