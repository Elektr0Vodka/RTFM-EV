/**
 * An "@" in a mention count, shown only in colourblind mode: there the red of a
 * mention and the colour of an ordinary count can look alike.
 */
export function MentionAt() {
  return (
    <span aria-hidden="true" className="hidden cvd:inline">
      @
    </span>
  );
}
