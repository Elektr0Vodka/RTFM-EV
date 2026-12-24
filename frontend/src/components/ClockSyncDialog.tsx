/**
 * Sets the clocks of several tracked repeaters, one at a time. Nothing is sent
 * until the user confirms; then each repeater gets a login and a `time` command
 * over the mesh, with a pause between repeaters.
 */

import { useEffect, useRef, useState } from 'react';

import { api } from '../api';
import { getRememberedServerPassword } from '../hooks/useRememberedServerPassword';
import { useT, type TFn } from '../i18n';
import { Button } from './ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from './ui/dialog';

export const SYNC_PAUSE_MS = 5000;

export interface ClockSyncTarget {
  public_key: string;
  name: string;
}

type Result =
  | { status: 'waiting' | 'login' | 'sending' | 'no_login' | 'stopped' }
  | { status: 'set' | 'not_set'; reply: string }
  | { status: 'failed'; error: string };

function resultText(result: Result, t: TFn): string {
  switch (result.status) {
    case 'set':
      return t('clocks_sync_status_set', { reply: result.reply });
    case 'not_set':
      return t('clocks_sync_status_not_set', { reply: result.reply });
    case 'failed':
      return t('clocks_sync_status_failed', { error: result.error });
    default:
      return t(`clocks_sync_status_${result.status}`);
  }
}

const resultColor: Partial<Record<Result['status'], string>> = {
  set: 'text-success-text',
  not_set: 'text-warning',
  no_login: 'text-warning',
  failed: 'text-destructive',
};

async function syncOne(publicKey: string, report: (result: Result) => void): Promise<void> {
  try {
    report({ status: 'login' });
    const login = await api.repeaterLogin(
      publicKey,
      getRememberedServerPassword('repeater', publicKey)
    );
    if (!login.authenticated) {
      report({ status: 'no_login' });
      return;
    }
    report({ status: 'sending' });
    const { response } = await api.sendRepeaterCommand(
      publicKey,
      `time ${Math.floor(Date.now() / 1000)}`
    );
    // The firmware answers "OK - clock set: ..." when it moved the clock.
    const confirmed = /^\s*>?\s*ok/i.test(response);
    report({ status: confirmed ? 'set' : 'not_set', reply: response });
  } catch (err) {
    report({ status: 'failed', error: err instanceof Error ? err.message : String(err) });
  }
}

interface Props {
  targets: ClockSyncTarget[];
  hostClock: 'ok' | 'disagrees' | 'unverified';
  onClose: () => void;
}

export function ClockSyncDialog({ targets, hostClock, onClose }: Props) {
  const t = useT();
  const [phase, setPhase] = useState<'confirm' | 'running' | 'done'>('confirm');
  const [results, setResults] = useState<Record<string, Result>>({});
  const [stopping, setStopping] = useState(false);
  const stopRef = useRef(false);

  // Leaving the page ends the run after the repeater it is busy with.
  useEffect(() => {
    stopRef.current = false;
    return () => {
      stopRef.current = true;
    };
  }, []);

  const set = (key: string, result: Result) => setResults((prev) => ({ ...prev, [key]: result }));

  const run = async () => {
    setPhase('running');
    targets.forEach((target) => set(target.public_key, { status: 'waiting' }));
    for (const [index, target] of targets.entries()) {
      if (index > 0 && !stopRef.current) {
        await new Promise((resolve) => setTimeout(resolve, SYNC_PAUSE_MS));
      }
      if (stopRef.current) {
        set(target.public_key, { status: 'stopped' });
        continue;
      }
      await syncOne(target.public_key, (result) => set(target.public_key, result));
    }
    setPhase('done');
  };

  const stop = () => {
    stopRef.current = true;
    setStopping(true);
  };

  return (
    // While it runs, only Stop ends it: Escape and the backdrop do nothing.
    <Dialog open onOpenChange={(open) => !open && phase !== 'running' && onClose()}>
      <DialogContent hideCloseButton>
        <DialogHeader>
          <DialogTitle>{t('clocks_sync_title')}</DialogTitle>
          <DialogDescription>
            {t('clocks_sync_explain', { seconds: SYNC_PAUSE_MS / 1000 })}
          </DialogDescription>
        </DialogHeader>

        {phase === 'confirm' && (
          <div className="space-y-1 text-compact">
            <p className="text-muted-foreground">{t('clocks_sync_forward_only')}</p>
            {hostClock === 'disagrees' && (
              <p className="text-destructive">{t('clocks_sync_host_disagrees')}</p>
            )}
            {hostClock === 'unverified' && (
              <p className="text-warning">{t('clocks_sync_host_unverified')}</p>
            )}
          </div>
        )}

        <ul className="max-h-60 space-y-1 overflow-y-auto text-xs">
          {targets.map((target) => {
            const result = results[target.public_key];
            return (
              <li key={target.public_key} className="flex flex-wrap justify-between gap-x-3">
                <span className="font-medium">{target.name}</span>
                {result && (
                  <span className={resultColor[result.status] ?? 'text-muted-foreground'}>
                    {resultText(result, t)}
                  </span>
                )}
              </li>
            );
          })}
        </ul>
        {phase === 'done' && (
          <p className="text-tiny text-muted-foreground">{t('clocks_sync_after')}</p>
        )}

        <DialogFooter className="gap-2 sm:gap-0">
          {phase === 'confirm' && (
            <>
              <Button type="button" variant="outline" onClick={onClose}>
                {t('common_cancel')}
              </Button>
              <Button type="button" onClick={() => void run()}>
                {t('clocks_sync_confirm', { count: targets.length })}
              </Button>
            </>
          )}
          {phase === 'running' && (
            <Button type="button" variant="outline" onClick={stop} disabled={stopping}>
              {t('clocks_sync_stop')}
            </Button>
          )}
          {phase === 'done' && (
            <Button type="button" onClick={onClose}>
              {t('common_close')}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
