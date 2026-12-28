import type { Locale, TFn } from '../../i18n';
import type { MarkLabel } from '../../utils/listMarks';
import { formatDayLabel, startOfLocalDay } from '../../utils/dayLabel';
import { formatDateTime } from '../../utils/localeFormat';

export function typeLabel(t: TFn, type: number): string {
  switch (type) {
    case 1:
      return t('common_client');
    case 2:
      return t('common_repeater');
    case 3:
      return t('common_room');
    case 4:
      return t('common_sensor');
    default:
      return t('common_unknown');
  }
}

/** The words for a mark on the jump rail. */
export function contactMarkText(label: MarkLabel, t: TFn, locale: Locale): string {
  switch (label.kind) {
    case 'text':
      return label.text;
    case 'key':
      return t(label.key, label.params);
    case 'day':
      return formatDayLabel(label.day, startOfLocalDay(Date.now()), {
        today: t('chat_day_today'),
        yesterday: t('chat_day_yesterday'),
      });
    case 'month':
      return formatDateTime(locale, new Date(label.year, label.month, 1), {
        month: 'long',
        year: 'numeric',
      });
    case 'type':
      return typeLabel(t, label.type);
    case 'quiet':
      return t('chat_rail_quiet', { when: contactMarkText(label.when, t, locale) });
    case 'range':
      return t('list_rail_range', {
        from: contactMarkText(label.from, t, locale),
        to: contactMarkText(label.to, t, locale),
      });
  }
}
