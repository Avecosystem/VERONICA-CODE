/**
 * Fitting text into a fixed width.
 *
 * The terminal bands are measured before they are drawn, so a line that wraps
 * would push the prompt card or the approval dialog off the screen. Every
 * band therefore cuts its text to the space it has instead of wrapping it.
 */

/**
 * Cut a string to a width.
 *
 * When the text does not fit, the end is replaced with an ellipsis so the
 * reader still sees that something was cut.
 */
export function fitText(value: string, width: number, ellipsis = '…'): string {
  const limit = Math.floor(width);
  if (limit <= 0) return '';
  if (value.length <= limit) return value;
  if (limit <= ellipsis.length) return ellipsis.slice(0, limit);
  return `${value.slice(0, limit - ellipsis.length)}${ellipsis}`;
}

/**
 * The window of a text that keeps the caret visible.
 *
 * The input can be longer than the card. The returned window shows the text
 * around the cursor, with an ellipsis in front when the beginning is cut off.
 */
export function windowAround(value: string, cursor: number, width: number): string {
  const limit = Math.max(1, Math.floor(width));
  const position = Math.max(0, Math.min(cursor, value.length));
  if (value.length <= limit) return value;

  const end = Math.min(value.length, Math.max(position, limit));
  const start = Math.max(0, end - limit);
  const windowed = value.slice(start, end);
  if (start === 0) return windowed;

  // The ellipsis takes the first column of the window.
  return `…${windowed.slice(windowed.length - (limit - 1))}`;
}
