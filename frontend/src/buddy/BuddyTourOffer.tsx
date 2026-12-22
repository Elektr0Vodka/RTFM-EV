import { useId } from 'react';
import { Button } from '../components/ui/button';
import { useT } from '../i18n';
import {
  declineBuddyTourOffer,
  snoozeBuddyTourOffer,
  startBuddyTour,
  useWhatsNewCount,
} from './buddyTour';
import type { BuddyTourId } from './buddyTourSteps';

/** i18n key prefix of a tour's card; the walkthrough keeps its original keys. */
function offerKey(tour: BuddyTourId): string {
  return tour === 'main' ? 'buddy_tour_offer' : `buddy_tour_offer_${tour}`;
}

/**
 * The card that offers a tour once: the guided walkthrough on a fresh install
 * (no buddy is loaded before the user says yes), an add-on tour the first time
 * a radio with its features is connected, the visible changes after an update. It is a bar in the app's own layout,
 * not an overlay: it takes its own height at the bottom, so it never covers a
 * page's controls, and every dialog opens above it.
 */
export function BuddyTourOffer({ tour }: { tour: BuddyTourId }) {
  const t = useT();
  const titleId = useId();
  const count = useWhatsNewCount();
  const whatsNew = tour === 'whatsnew';
  const text = `${offerKey(tour)}_text${whatsNew && count === 1 ? '_one' : ''}`;
  return (
    <div
      role="dialog"
      aria-modal="false"
      aria-labelledby={titleId}
      data-buddy-tour-offer={tour}
      data-winter-floor=""
      className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-2 border-t border-border bg-popover px-3 py-2 text-popover-foreground"
    >
      <div className="min-w-0 flex-1 basis-64">
        <h2 id={titleId} className="text-sm font-semibold">
          {t(`${offerKey(tour)}_title`)}
        </h2>
        <p className="text-sm leading-snug">{t(text, { count })}</p>
      </div>
      <div className="ml-auto flex flex-wrap justify-end gap-2">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="h-8 text-xs"
          onClick={() => declineBuddyTourOffer(tour)}
        >
          {t(whatsNew ? 'buddy_tour_offer_whatsnew_never' : 'buddy_tour_offer_never')}
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-8"
          onClick={() => snoozeBuddyTourOffer(tour)}
        >
          {t('buddy_tour_offer_later')}
        </Button>
        <Button type="button" size="sm" className="h-8" onClick={() => startBuddyTour(tour, true)}>
          {t(whatsNew ? 'buddy_tour_offer_whatsnew_start' : 'buddy_tour_offer_start')}
        </Button>
      </div>
    </div>
  );
}
