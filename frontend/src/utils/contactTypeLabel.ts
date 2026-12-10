import type { TFn } from '../i18n';

/** The contact type's name (client, repeater, room, sensor) in the UI language. */
export function contactTypeLabel(type: number, t: TFn): string {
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
