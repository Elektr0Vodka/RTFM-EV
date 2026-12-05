/**
 * Loop finder on the contact page (plan 37): how many stored packets in the
 * last 48 hours passed this node twice, and the most recent of them. Uses the
 * same settings as the Mesh Health "Loops" tab. Read-only.
 *
 * Repeaters always show the section (a "none" line is useful there); other
 * nodes only when a loop points at them.
 */

import { useEffect, useState } from 'react';
import { api } from '../api';
import { useT } from '../i18n';
import {
  LoopKindChip,
  LoopPath,
  fmtLoopStamp,
  loadLoopFinderSettings,
  type NodeLoopsResponse,
} from './MeshLoopsPanel';

const RECENT = 5;

export function ContactLoopsSection({
  publicKey,
  alwaysShow,
}: {
  publicKey: string;
  /** Show the section with a "none" line when no loop points at the node. */
  alwaysShow: boolean;
}) {
  const t = useT();
  const [data, setData] = useState<NodeLoopsResponse | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    const settings = loadLoopFinderSettings();
    setData(null);
    api
      .getNodeLoops(
        publicKey,
        { minHash: settings.minHash, maxHopKm: settings.maxHopKm, limit: RECENT },
        controller.signal
      )
      .then(setData)
      .catch(() => {
        if (!controller.signal.aborted) setData(null);
      });
    return () => controller.abort();
  }, [publicKey]);

  if (!data) return null;
  const total = data.kinds.loop + data.kinds.probable + data.kinds.possible;
  if (total === 0 && !alwaysShow) return null;

  return (
    <div className="px-5 py-3 border-b border-border" data-testid="contact-loops">
      {/* Same look as ContactInfoBody's SectionLabel (not imported: that file imports this one). */}
      <h3 className="text-[0.625rem] uppercase tracking-wider text-muted-foreground font-medium mb-1.5">
        {t('loop_finder_contact_heading')}
      </h3>
      {total === 0 ? (
        <p className="text-xs text-muted-foreground">{t('loop_finder_contact_none')}</p>
      ) : (
        <>
          <p className="text-xs text-muted-foreground mb-1.5">
            {t('loop_finder_contact_summary', {
              loop: data.kinds.loop,
              probable: data.kinds.probable,
              possible: data.kinds.possible,
            })}
          </p>
          <div className="space-y-1.5">
            {data.packets.map((p) => (
              <div key={p.payload_hash} className="text-xs">
                <div className="flex items-center gap-1.5">
                  <LoopKindChip kind={p.kind} />
                  <span className="font-medium">{p.payload_type}</span>
                  <span className="text-muted-foreground ml-auto shrink-0">
                    {fmtLoopStamp(p.last_seen)}
                  </span>
                </div>
                <LoopPath packet={p} />
              </div>
            ))}
          </div>
        </>
      )}
      <p className="mt-1.5 text-[11px] text-muted-foreground">{t('loop_finder_contact_hint')}</p>
    </div>
  );
}
