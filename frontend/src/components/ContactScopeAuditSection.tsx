/**
 * Scope audit on a repeater's contact page (plan 37): its last stored region
 * answer next to the regions heard from it in the last 48 hours. Read-only;
 * with no stored answer it says so ("No list") and asks for nothing.
 */

import { useEffect, useState } from 'react';
import { api } from '../api';
import { useT } from '../i18n';
import { fmtLoopStamp } from './MeshLoopsPanel';
import {
  DeclaredChips,
  ObservedChips,
  ScopeStatusChip,
  fmtShare,
  sourceLabel,
  type NodeScopeAuditResponse,
} from './MeshScopeAuditPanel';

export function ContactScopeAuditSection({ publicKey }: { publicKey: string }) {
  const t = useT();
  const [data, setData] = useState<NodeScopeAuditResponse | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    setData(null);
    api
      .getNodeScopeAudit(publicKey, controller.signal)
      .then(setData)
      .catch(() => {
        if (!controller.signal.aborted) setData(null);
      });
    return () => controller.abort();
  }, [publicKey]);

  if (!data) return null;
  const audit = data.audit;

  return (
    <div className="px-5 py-3 border-b border-border" data-testid="contact-scope-audit">
      {/* Same look as ContactInfoBody's SectionLabel (not imported: that file imports this one). */}
      <h3 className="text-[0.625rem] uppercase tracking-wider text-muted-foreground font-medium mb-1.5 flex items-center gap-1.5">
        {t('scope_audit_contact_heading')}
        <ScopeStatusChip status={audit.status} />
      </h3>
      {audit.status === 'unknown' ? (
        <p className="text-xs text-muted-foreground">{t('scope_audit_contact_unknown')}</p>
      ) : (
        <div className="space-y-1.5 text-xs">
          {audit.fetched_at != null && (
            <p className="text-muted-foreground">
              {t('scope_audit_list_from', {
                when: fmtLoopStamp(audit.fetched_at),
                source: sourceLabel(audit.source, t),
              })}
            </p>
          )}
          <div>
            <div className="text-muted-foreground mb-0.5">{t('scope_audit_col_declared')}</div>
            <DeclaredChips audit={audit} />
          </div>
          <div>
            <div className="text-muted-foreground mb-0.5">{t('scope_audit_col_heard')}</div>
            <ObservedChips audit={audit} />
          </div>
          {audit.declared_not_seen.length > 0 && (
            <p className="text-warning">
              {t('scope_audit_flag_not_seen', { names: audit.declared_not_seen.join(', ') })}
            </p>
          )}
          {audit.seen_not_declared.length > 0 && (
            <p className="text-destructive">
              {t('scope_audit_flag_not_declared', { names: audit.seen_not_declared.join(', ') })}
            </p>
          )}
          {audit.copies > 0 && (
            <p className="text-muted-foreground">
              {t('scope_audit_flag_unknown_share', {
                share: fmtShare(audit.unknown_share),
                count: audit.unknown_copies,
                total: audit.copies,
              })}
            </p>
          )}
        </div>
      )}
      <p className="mt-1.5 text-[11px] text-muted-foreground">{t('scope_audit_contact_hint')}</p>
    </div>
  );
}
