/** The day above its first message: a quiet line, so the unread divider stands out from it. */
export function DaySeparator({ label }: { label: string }) {
  return (
    <div
      data-testid="chat-day-separator"
      className="my-3 flex w-full items-center gap-3 text-tiny font-medium text-muted-foreground"
    >
      <span className="h-px flex-1 bg-border" aria-hidden="true" />
      <span>{label}</span>
      <span className="h-px flex-1 bg-border" aria-hidden="true" />
    </div>
  );
}
