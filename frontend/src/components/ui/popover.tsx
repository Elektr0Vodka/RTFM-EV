import {
  OverlayContent,
  OverlayRoot,
  OverlayTrigger,
  useOverlay,
  type OverlayContentProps,
  type OverlayRootProps,
  type OverlayTriggerProps,
} from './overlay';

/**
 * A panel under a button that holds controls (checkboxes, a slider, a form),
 * not a list of actions: use DropdownMenu for that. Non-modal: the page stays
 * usable. Escape closes it and puts focus back on the trigger; a press outside
 * closes it. Give the content an aria-label; it has role="dialog".
 *
 *   <Popover open={open} onOpenChange={setOpen}>
 *     <PopoverTrigger asChild><button ...>...</button></PopoverTrigger>
 *     <PopoverContent aria-label={...} className="right-0 mt-1 w-56 p-2">...</PopoverContent>
 *   </Popover>
 */
function Popover(props: OverlayRootProps) {
  return <OverlayRoot kind="dialog" {...props} />;
}

function PopoverTrigger(props: OverlayTriggerProps) {
  return <OverlayTrigger {...props} />;
}

/** Placement and padding come from the caller (`right-0 mt-1 w-56 p-2`, ...). */
function PopoverContent(props: OverlayContentProps) {
  return (
    <OverlayContent
      baseClassName="absolute z-50 rounded-md border border-border bg-popover shadow-lg"
      {...props}
    />
  );
}

/** Close the popover from inside it (a link, a Done button). */
function usePopoverClose(): () => void {
  return useOverlay('usePopoverClose').closeAndReturn;
}

export { Popover, PopoverTrigger, PopoverContent, usePopoverClose };
