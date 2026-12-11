'use client';

import * as React from 'react';
import * as TabsPrimitive from '@radix-ui/react-tabs';

import { cn } from '@/lib/utils';

const Tabs = TabsPrimitive.Root;

const TabsList = React.forwardRef<
  React.ElementRef<typeof TabsPrimitive.List>,
  React.ComponentPropsWithoutRef<typeof TabsPrimitive.List>
>(({ className, ...props }, ref) => (
  <TabsPrimitive.List
    ref={ref}
    className={cn(
      'inline-flex h-10 items-center justify-center rounded-md bg-muted p-1 text-muted-foreground',
      className
    )}
    {...props}
  />
));
TabsList.displayName = TabsPrimitive.List.displayName;

const TabsTrigger = React.forwardRef<
  React.ElementRef<typeof TabsPrimitive.Trigger>,
  React.ComponentPropsWithoutRef<typeof TabsPrimitive.Trigger>
>(({ className, ...props }, ref) => (
  <TabsPrimitive.Trigger
    ref={ref}
    className={cn(
      'inline-flex items-center justify-center whitespace-nowrap rounded-sm px-3 py-1.5 text-sm font-medium ring-offset-background transition-all focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50 data-[state=active]:bg-background data-[state=active]:text-foreground data-[state=active]:shadow-xs',
      className
    )}
    {...props}
  />
));
TabsTrigger.displayName = TabsPrimitive.Trigger.displayName;

const TabsContent = React.forwardRef<
  React.ElementRef<typeof TabsPrimitive.Content>,
  React.ComponentPropsWithoutRef<typeof TabsPrimitive.Content>
>(({ className, ...props }, ref) => (
  <TabsPrimitive.Content
    ref={ref}
    className={cn(
      'mt-2 ring-offset-background focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2',
      className
    )}
    {...props}
  />
));
TabsContent.displayName = TabsPrimitive.Content.displayName;

export interface PageTabItem<T extends string = string> {
  value: T;
  label: React.ReactNode;
  /** Extra content after the label, such as a count. */
  badge?: React.ReactNode;
  'data-testid'?: string;
}

interface PageTabsProps<T extends string> {
  value: T;
  onValueChange: (value: T) => void;
  items: readonly PageTabItem<T>[];
  'aria-label': string;
  className?: string;
  'data-testid'?: string;
  /**
   * `manual`: arrows only move focus, Enter or Space selects. For tabs that ask
   * before switching: when the question closes, focus returns to the clicked
   * tab, and selecting on focus would ask again.
   */
  activationMode?: 'automatic' | 'manual';
}

/**
 * The tab strip of a page, for PageHeader's `tabs` slot. Radix Tabs underneath:
 * role tablist/tab, arrow keys move between tabs and select them, Home/End jump.
 * From md up the tabs wrap; below md they are one strip that scrolls sideways
 * and keeps the active tab in view, with 40 px touch targets on coarse pointers.
 * The page renders the active tab's content itself.
 */
function PageTabs<T extends string>({
  value,
  onValueChange,
  items,
  'aria-label': ariaLabel,
  className,
  'data-testid': testId,
  activationMode,
}: PageTabsProps<T>) {
  const listRef = React.useRef<HTMLDivElement>(null);

  // Scroll the strip sideways so the active tab is never off screen.
  React.useEffect(() => {
    const strip = listRef.current;
    const tab = strip?.querySelector<HTMLElement>('[data-state="active"]');
    if (!strip || !tab) return;
    const margin = 24; // leaves a bit of the neighbouring tab in view
    if (tab.offsetLeft - margin < strip.scrollLeft) {
      strip.scrollLeft = tab.offsetLeft - margin;
    } else if (tab.offsetLeft + tab.offsetWidth + margin > strip.scrollLeft + strip.clientWidth) {
      strip.scrollLeft = tab.offsetLeft + tab.offsetWidth + margin - strip.clientWidth;
    }
  }, [value]);

  return (
    <TabsPrimitive.Root
      value={value}
      onValueChange={(v) => onValueChange(v as T)}
      activationMode={activationMode}
    >
      <TabsPrimitive.List
        ref={listRef}
        aria-label={ariaLabel}
        data-slot="page-tabs"
        data-testid={testId}
        className={cn(
          'relative flex gap-1 overflow-x-auto rounded-md bg-muted p-0.5 md:w-fit md:flex-wrap md:overflow-x-visible',
          className
        )}
      >
        {items.map((item) => (
          <TabsPrimitive.Trigger
            key={item.value}
            value={item.value}
            data-testid={item['data-testid']}
            // Radix selects on mousedown and keys; a plain click (assistive tech,
            // element.click()) selects too.
            onClick={() => onValueChange(item.value)}
            className="inline-flex shrink-0 items-center whitespace-nowrap rounded px-2.5 py-1 text-xs font-medium text-muted-foreground transition-colors data-[state=inactive]:hover:text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:min-h-10 pointer-coarse:px-3 data-[state=active]:bg-primary data-[state=active]:text-primary-foreground"
          >
            {item.label}
            {item.badge}
          </TabsPrimitive.Trigger>
        ))}
      </TabsPrimitive.List>
    </TabsPrimitive.Root>
  );
}

export { Tabs, TabsList, TabsTrigger, TabsContent, PageTabs };
