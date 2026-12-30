import { categoryName, eventSubject, eventWhen } from '../../eventMarks/labels';
import { MarkShape } from '../../eventMarks/MarkShape';
import { useT } from '../../i18n';
import type { EventCategory, TimelineEvent } from '../../types';

/** An event in the card of a mark: its title, category, time, subject and note. */
export function MarkCardEntry({
  event,
  category,
  colour,
}: {
  event: TimelineEvent & { note?: string | null };
  category: EventCategory | undefined;
  colour: string;
}) {
  const t = useT();
  return (
    <span className="flex min-w-0 items-start gap-2 text-left">
      <MarkShape shape={category?.shape ?? 'flag'} colour={colour} className="mt-0.5" />
      <span className="min-w-0 flex-1">
        <span className="block break-words font-medium">{event.title}</span>
        <span className="block text-muted-foreground">
          {[category && categoryName(category, t), eventWhen(event, t)].filter(Boolean).join(' · ')}
        </span>
        {event.subject_type !== 'install' && (
          <span className="block truncate text-muted-foreground">{eventSubject(event, t)}</span>
        )}
        {event.note && (
          <span className="line-clamp-4 whitespace-pre-line break-words">{event.note}</span>
        )}
      </span>
    </span>
  );
}
