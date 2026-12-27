import { memo, useEffect, useMemo, useRef } from 'react';
import { Pause, Play, X } from 'lucide-react';

import { categoriesOnGraph, useMarksSettings } from '../../eventMarks/choices';
import { eventWhen } from '../../eventMarks/labels';
import { MarkShape, markStyle, useMarkColour } from '../../eventMarks/MarkShape';
import { INSTALL } from '../../eventMarks/subject';
import { useT } from '../../i18n';
import { usePlaybackState, type PlaybackStore } from '../../map/packets/playbackStore';
import type { EventCategory, EventMark, PlaybackSpan } from '../../types';
import { layoutMarks } from '../charts/markLayout';
import { timeScale } from '../charts/markScale';
import { useChartWidth } from '../charts/useChartSize';
import { useEventCategories, useEventMarks } from '../charts/useEventMarks';
import { Button } from '../ui/button';
import { SegmentedControl } from '../ui/segmented';
import {
  PLAYBACK_HOURS,
  PLAYBACK_RATES,
  PLAYBACKS,
  stretchAt,
  type Gap,
  type PlaybackHours,
} from './playback';
import { formatSince } from './shared';
import type { PlaybackClock, PlaybackSource } from './usePlayback';

/** The name of this time bar in the settings for event marks. */
const MARKS_ON = 'mesh-playback';
const NO_CATEGORIES: EventCategory[] = [];
/** Half the handle of the slider: where the first and the last moment are. */
const INSET = 8;
/** One press of an arrow key moves this part of the bar. */
const STEPS = 240;

const HATCH =
  'repeating-linear-gradient(135deg, hsl(var(--muted-foreground)) 0 2px, transparent 2px 6px)';

function useEventsOn(span: PlaybackSpan) {
  const settings = useMarksSettings();
  const categories = useEventCategories(settings.enabled) ?? NO_CATEGORIES;
  const shown = useMemo(
    () => categoriesOnGraph(settings, MARKS_ON, categories),
    [settings, categories]
  );
  const events = useEventMarks(
    settings.enabled
      ? { from: span.start, to: span.end, subject: INSTALL, categories: shown }
      : null
  );
  const markColour = useMarkColour();
  const look = (event: EventMark) => {
    const category = categories.find(({ id }) => id === event.category_id);
    return {
      shape: category?.shape ?? 'flag',
      colour: category ? markColour(category) : 'var(--cat-slate)',
    };
  };
  return { events, look };
}

/** The bar under the slider: what is stored, what was not heard, and the events. */
const Track = memo(function Track({
  span,
  gapLabel,
  onGoTo,
}: {
  span: PlaybackSpan;
  gapLabel: (gap: Gap) => string;
  onGoTo: (seconds: number) => void;
}) {
  const [box, width] = useChartWidth();
  const { events, look } = useEventsOn(span);
  const { flags, bands } = useMemo(() => {
    const scale = timeScale([span.start, span.end]);
    return scale ? layoutMarks(events, scale, width) : { flags: [], bands: [] };
  }, [events, span, width]);
  const part = (seconds: number) => `${(100 * seconds) / (span.end - span.start)}%`;
  return (
    <div ref={box} className="absolute inset-y-0" style={{ left: INSET, right: INSET }}>
      <div className="absolute inset-x-0 top-6 h-2 overflow-hidden rounded bg-muted-foreground/25">
        {bands.map(({ event, x, width: wide }) => (
          <span
            key={event.id}
            className="absolute inset-y-0 opacity-50"
            style={{ left: x, width: wide, background: look(event).colour }}
          />
        ))}
      </div>
      {span.gaps.map((gap) => (
        <span
          key={gap.start}
          title={gapLabel(gap)}
          data-testid="playback-gap"
          className="absolute top-5 h-4 border-x border-muted-foreground bg-background"
          style={{
            left: part(gap.start - span.start),
            width: part(gap.end - gap.start),
            backgroundImage: HATCH,
          }}
        />
      ))}
      {/* For a pointer. The list under the bar has the same events for everyone. */}
      {flags.map(({ key, x, events: here }) => (
        <span
          key={key}
          aria-hidden="true"
          data-testid="playback-flag"
          title={here.map((event) => event.title).join(', ')}
          className="absolute top-0 flex h-5 w-4 -translate-x-1/2 cursor-pointer justify-center"
          style={{ ...markStyle(look(here[0]).colour), left: x }}
          onClick={() => onGoTo(here[0].starts_at)}
        >
          <MarkShape {...look(here[0])} />
          <span className="absolute bottom-0 h-1.5 w-px bg-foreground/60" />
        </span>
      ))}
    </div>
  );
});

/** The events of the span by name and time: one press goes there. */
const EventList = memo(function EventList({
  span,
  onGoTo,
}: {
  span: PlaybackSpan;
  onGoTo: (seconds: number) => void;
}) {
  const t = useT();
  const { events, look } = useEventsOn(span);
  if (events.length === 0) return null;
  return (
    <ul
      aria-label={t('visualizer_playback_events')}
      className="flex min-w-0 max-w-full gap-1.5 overflow-x-auto pb-0.5"
    >
      {events.map((event) => (
        <li key={event.id} className="shrink-0">
          <Button
            variant="outline"
            size="xs"
            title={`${event.title}, ${eventWhen(event, t)}`}
            onClick={() => onGoTo(event.starts_at)}
          >
            <MarkShape {...look(event)} className="mr-1.5" />
            <span className="mr-1.5 tabular-nums text-muted-foreground">
              {formatSince(event.starts_at * 1000)}
            </span>
            <span className="max-w-48 truncate">{event.title}</span>
          </Button>
        </li>
      ))}
    </ul>
  );
});

function PlayButton({ store, clock }: { store: PlaybackStore; clock: PlaybackClock }) {
  const t = useT();
  const { playing } = usePlaybackState(store).snapshot;
  const ref = useRef<HTMLButtonElement>(null);
  useEffect(() => ref.current?.focus({ preventScroll: true }), []);
  return (
    <Button
      ref={ref}
      variant="secondary"
      size="icon"
      aria-label={t(playing ? 'map_playback_pause' : 'map_playback_play')}
      onClick={playing ? clock.pause : clock.play}
    >
      {playing ? (
        <Pause className="h-4 w-4" aria-hidden />
      ) : (
        <Play className="h-4 w-4" aria-hidden />
      )}
    </Button>
  );
}

function Now({ store }: { store: PlaybackStore }) {
  const { currentMs } = usePlaybackState(store).snapshot;
  return (
    <span className="text-base font-medium tabular-nums" data-testid="playback-time">
      {formatSince(currentMs, true)}
    </span>
  );
}

function TimeSlider({ store, clock }: { store: PlaybackStore; clock: PlaybackClock }) {
  const t = useT();
  const { snapshot, range } = usePlaybackState(store);
  const { minMs, maxMs } = range;
  const { currentMs } = snapshot;
  const share = maxMs > minMs ? (currentMs - minMs) / (maxMs - minMs) : 0;
  return (
    <>
      <span
        className="pointer-events-none absolute top-[27px] h-0.5 bg-primary"
        style={{ left: INSET, width: `calc((100% - ${2 * INSET}px) * ${share})` }}
      />
      <input
        type="range"
        aria-label={t('map_playback_timeline_aria')}
        aria-valuetext={formatSince(currentMs)}
        min={minMs}
        max={maxMs}
        step={Math.max(1000, Math.round((maxMs - minMs) / STEPS / 1000) * 1000)}
        value={currentMs}
        onChange={(event) => clock.seek(Number(event.target.value))}
        onKeyDown={(event) => {
          if (event.key !== ' ') return;
          event.preventDefault();
          if (snapshot.playing) clock.pause();
          else clock.play();
        }}
        className="absolute inset-x-0 top-4 h-6 w-full cursor-pointer appearance-none rounded bg-transparent [&::-moz-range-thumb]:h-4 [&::-moz-range-thumb]:w-4 [&::-moz-range-thumb]:rounded-full [&::-moz-range-thumb]:border-2 [&::-moz-range-thumb]:border-background [&::-moz-range-thumb]:bg-primary [&::-webkit-slider-thumb]:h-4 [&::-webkit-slider-thumb]:w-4 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:border-2 [&::-webkit-slider-thumb]:border-solid [&::-webkit-slider-thumb]:border-background [&::-webkit-slider-thumb]:bg-primary"
      />
    </>
  );
}

function Speed({ store, clock }: { store: PlaybackStore; clock: PlaybackClock }) {
  const t = useT();
  const { rate } = usePlaybackState(store).snapshot;
  return (
    <SegmentedControl
      aria-label={t('map_playback_speed_aria')}
      value={String(rate)}
      onValueChange={(next) => clock.setRate(Number(next))}
      options={PLAYBACK_RATES.map((one) => ({
        value: String(one),
        label: t('map_playback_speed', { rate: one }),
        title:
          one < 60
            ? t('visualizer_playback_speed_seconds', { count: one })
            : t('visualizer_playback_speed_minutes', { count: one / 60 }),
      }))}
    />
  );
}

/** What the lines stand for at this moment, or why there are none. */
function Lines({
  store,
  span,
  trail,
  gapLabel,
}: {
  store: PlaybackStore;
  span: PlaybackSpan;
  trail: number;
  gapLabel: (gap: Gap) => string;
}) {
  const t = useT();
  const stretch = stretchAt(usePlaybackState(store).snapshot.currentMs / 1000, span, trail);
  if (stretch.gap) return <span role="status">{gapLabel(stretch.gap)}</span>;
  if (!stretch.cut) return <>{t('visualizer_playback_lines', { count: trail / 60 })}</>;
  return (
    <>
      {t(
        stretch.cut === 'gap' ? 'visualizer_playback_lines_gap' : 'visualizer_playback_lines_start',
        { time: formatSince(stretch.from * 1000) }
      )}
    </>
  );
}

/** Over the graph while the clock stands in a time that was not heard. */
export function NotHeard({ source, store }: { source: PlaybackSource; store: PlaybackStore }) {
  const t = useT();
  const at = usePlaybackState(store).snapshot.currentMs / 1000;
  if (!source.span || !stretchAt(at, source.span, 0).gap) return null;
  return (
    <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center bg-background/70 p-4">
      <p className="rounded border border-border bg-background px-3 py-2 text-sm">
        {t('visualizer_playback_no_picture')}
      </p>
    </div>
  );
}

export function PlaybackBar({
  source,
  clock,
  hours,
  onHours,
  onRetry,
  onClose,
}: {
  source: PlaybackSource | null;
  clock: PlaybackClock;
  hours: PlaybackHours;
  onHours: (hours: PlaybackHours) => void;
  onRetry: () => void;
  onClose: () => void;
}) {
  const t = useT();
  const span = source?.pairs ? source.span : null;
  const playable = span !== null && span.oldest !== null;
  const { trail } = PLAYBACKS[hours];
  const gapLabel = useMemo(
    () => (gap: Gap) =>
      t(span?.sampled ? 'visualizer_playback_gap' : 'visualizer_playback_gap_unsure', {
        from: formatSince(gap.start * 1000),
        to: formatSince(gap.end * 1000),
      }),
    [t, span]
  );
  const { seek } = clock;
  const goTo = useMemo(() => (seconds: number) => seek(seconds * 1000), [seek]);

  let note: React.ReactNode = null;
  if (source?.failed || clock.status === 'failed') {
    note = (
      <span role="alert" className="flex items-center gap-2">
        {t('visualizer_playback_failed')}
        <Button variant="outline" size="xs" onClick={source?.failed ? onRetry : clock.retry}>
          {t('visualizer_playback_retry')}
        </Button>
      </span>
    );
  } else if (span && !playable) note = t('visualizer_playback_empty');
  else if (!span || clock.status === 'loading') note = t('visualizer_playback_loading');

  return (
    <section
      aria-label={t('visualizer_playback_label')}
      className="flex flex-col gap-1 border-t border-border px-3 py-1.5 text-xs"
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        {playable && (
          <>
            <PlayButton store={clock.store} clock={clock} />
            <Now store={clock.store} />
          </>
        )}
        <p className="order-1 w-full min-w-0 text-muted-foreground md:order-none md:w-auto md:flex-1">
          {note ??
            (span && <Lines store={clock.store} span={span} trail={trail} gapLabel={gapLabel} />)}
        </p>
        <div className="order-2 flex flex-wrap items-center gap-1 md:order-none md:gap-x-3">
          <SegmentedControl
            aria-label={t('visualizer_playback_hours')}
            value={String(hours)}
            onValueChange={(next) => onHours(Number(next) as PlaybackHours)}
            options={PLAYBACK_HOURS.map((one) => ({
              value: String(one),
              label: t('visualizer_playback_hours_value', { n: one }),
            }))}
          />
          {playable && <Speed store={clock.store} clock={clock} />}
        </div>
        <Button
          variant="ghost"
          size="icon"
          className="ml-auto md:ml-0"
          aria-label={t('visualizer_playback_close')}
          title={t('visualizer_playback_close')}
          onClick={onClose}
        >
          <X className="h-4 w-4" aria-hidden />
        </Button>
      </div>
      {playable && (
        <>
          <div className="relative h-10">
            <Track span={span} gapLabel={gapLabel} onGoTo={goTo} />
            <TimeSlider store={clock.store} clock={clock} />
          </div>
          <div className="flex items-start justify-between gap-3 text-muted-foreground">
            <span>
              {span.start === span.oldest
                ? t('visualizer_playback_stored_from', { time: formatSince(span.start * 1000) })
                : formatSince(span.start * 1000)}
            </span>
            {span.gaps.length > 0 && (
              <span className="flex items-center gap-1.5">
                <span
                  aria-hidden="true"
                  className="h-3 w-5 border-x border-muted-foreground"
                  style={{ backgroundImage: HATCH }}
                />
                {t(
                  span.sampled
                    ? 'visualizer_playback_legend_gap'
                    : 'visualizer_playback_legend_gap_unsure'
                )}
                <ul className="sr-only">
                  {span.gaps.map((gap) => (
                    <li key={gap.start}>{gapLabel(gap)}</li>
                  ))}
                </ul>
              </span>
            )}
            <span>{formatSince((span.end - 1) * 1000)}</span>
          </div>
          <EventList span={span} onGoTo={goTo} />
        </>
      )}
    </section>
  );
}
