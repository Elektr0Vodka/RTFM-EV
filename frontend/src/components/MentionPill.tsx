import { cn } from '@/lib/utils';

/**
 * An `@[name]` mention, drawn the same way in chat and on the Mentions page.
 * The brackets are wire syntax: the pill shows `@name`.
 */
export function MentionPill({ name, isOwn }: { name: string; isOwn: boolean }) {
  return (
    <span
      className={cn(
        'rounded px-0.5',
        isOwn ? 'bg-primary/30 text-primary font-medium' : 'bg-muted-foreground/20'
      )}
    >
      @{name}
    </span>
  );
}
