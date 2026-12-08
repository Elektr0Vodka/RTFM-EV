import { useT } from '../../i18n';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '../ui/dialog';
import { cardsByFamily } from './cardRegistry';
import { CARD_FAMILIES, type CardDefinition } from './cardTypes';

interface CardCatalogDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onAdd: (def: CardDefinition) => void;
}

/** Pick a card to add, grouped by family; families without cards are hidden. */
export function CardCatalogDialog({ open, onOpenChange, onAdd }: CardCatalogDialogProps) {
  const t = useT();
  const families = cardsByFamily();
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('dashboards_catalog_title')}</DialogTitle>
          <DialogDescription>{t('dashboards_catalog_description')}</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          {CARD_FAMILIES.filter((family) => families[family].length > 0).map((family) => (
            <section key={family} className="space-y-2">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                {t(`dashboards_family_${family}`)}
              </h3>
              <ul className="space-y-1">
                {families[family].map((def) => (
                  <li key={def.type}>
                    <button
                      type="button"
                      onClick={() => onAdd(def)}
                      className="w-full rounded-md border border-border px-3 py-2 text-left hover:bg-accent focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <span className="block text-sm font-medium">{t(def.titleKey)}</span>
                      <span className="block text-xs text-muted-foreground">
                        {t(def.descriptionKey)}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}
