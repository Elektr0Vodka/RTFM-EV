import { useEffect, useState, type ReactNode } from 'react';

import { Button } from '../components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '../components/ui/dialog';
import { useLocale, useT } from '../i18n';
import {
  openWinterDialog,
  partNameKey,
  startNodeHunt,
  useWinter,
  winterEngine,
} from './controller';
import type { PartType } from './engine';
import { listWinterLines, loadWinterLines } from './lines';
import { readAlbum, readDaily } from './prefs';

/** Everybody there is to meet, in album order. */
const WHO = [
  'snowman',
  'crook',
  'clown',
  'acrobat',
  'baron',
  'cyclist',
  'tinkerer',
  'node',
  'santa',
  'ghost',
  'parrot',
  'gold',
  'ufo',
] as const;

interface Album {
  lines: { id: string; text: string }[];
  /** Parts found, and how many there are. */
  parts: [PartType, number][];
  allParts: number;
}

function AlbumSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <details className="border-t border-border pt-2">
      <summary className="cursor-pointer text-sm font-medium">{title}</summary>
      <ul className="mt-1 list-disc space-y-0.5 pl-5 text-compact">{children}</ul>
    </details>
  );
}

/** The scores, today's challenge, the node hunt and the album. */
export function WinterGameDialog() {
  const t = useT();
  const { locale } = useLocale();
  const s = useWinter();
  const [album, setAlbum] = useState<Album | null>(null);
  const seen = readAlbum();
  const daily = readDaily();

  useEffect(() => {
    let live = true;
    void Promise.all([winterEngine(), loadWinterLines(locale), import('./engine')]).then(
      ([engine, pack, { SNOW_PARTS }]) => {
        if (!live || !engine) return;
        const found = engine.found();
        const all = (Object.keys(SNOW_PARTS) as PartType[]).flatMap((type) =>
          Array.from({ length: SNOW_PARTS[type] }, (_, v): [PartType, number] => [type, v])
        );
        setAlbum({
          lines: listWinterLines(pack),
          parts: all.filter(([type, v]) => found.includes(`${type}:${v}`)),
          allParts: all.length,
        });
      }
    );
    return () => {
      live = false;
    };
  }, [locale]);

  const heard = album?.lines.filter((l) => seen.line.includes(l.id)) ?? [];
  const met = WHO.filter((w) => seen.who.includes(w));

  return (
    <Dialog open onOpenChange={(open) => !open && openWinterDialog(null)}>
      <DialogContent size="sm" aria-describedby={undefined}>
        <DialogHeader>
          <DialogTitle>{t('winter_game')}</DialogTitle>
        </DialogHeader>
        <div className="space-y-3 text-sm">
          <section>
            <h3 className="font-medium">{t('winter_daily')}</h3>
            <p>
              {t(`winter_challenge_${daily.kind}`, { n: daily.need })}{' '}
              {daily.done
                ? t('winter_daily_done')
                : t('winter_daily_progress', { got: daily.got, need: daily.need })}
            </p>
            <p className="text-muted-foreground">{t('winter_streak', { n: daily.streak })}</p>
          </section>
          <section className="space-y-1">
            <h3 className="font-medium">{t('winter_scores')}</h3>
            <p>{t('winter_bests', { combo: s.bestCombo, hunt: s.bestHunt })}</p>
            <p className="text-muted-foreground">
              {t('winter_thrown', {
                now: s.thrownNow,
                all: s.thrown,
                hitsNow: s.hitsNow,
                hits: s.hits,
              })}
            </p>
            <Button
              size="sm"
              disabled={!s.ball}
              onClick={() => {
                openWinterDialog(null);
                void startNodeHunt();
              }}
            >
              {t('winter_hunt')}
            </Button>
            {!s.ball && <p className="text-xs text-muted-foreground">{t('winter_needs_ball')}</p>}
          </section>
          <AlbumSection title={t('winter_album_who', { got: met.length, all: WHO.length })}>
            {WHO.map((w) => (
              <li key={w}>{met.includes(w) ? t(`winter_who_${w}`) : t('winter_who_unknown')}</li>
            ))}
          </AlbumSection>
          {album && (
            <>
              <AlbumSection
                title={t('winter_album_lines', { got: heard.length, all: album.lines.length })}
              >
                {heard.map((l) => (
                  <li key={l.id}>{l.text}</li>
                ))}
              </AlbumSection>
              <AlbumSection
                title={t('winter_album_parts', { got: album.parts.length, all: album.allParts })}
              >
                {album.parts.map(([type, v]) => (
                  <li key={`${type}:${v}`}>{t(partNameKey(type, v))}</li>
                ))}
              </AlbumSection>
            </>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
