/**
 * The mouse wheel.
 *
 * A terminal application that does not ask for mouse reports never sees the
 * wheel: the terminal scrolls its own scrollback instead, and the written
 * lines move up out of the window. That is exactly the "it scrolls the wrong
 * way" complaint this module fixes.
 *
 * The terminal is therefore asked to report mouse events in the SGR format
 * (mode 1006), which is unambiguous and survives UTF-8 and wide characters:
 *
 *     ESC [ < 64 ; column ; row M   → wheel up
 *     ESC [ < 65 ; column ; row M   → wheel down
 *
 * The sequences arrive as ordinary input, so they are parsed out of the
 * keystrokes and never end up in the prompt box.
 */

/** Turn mouse reporting on. */
export const MOUSE_ON = '\x1b[?1000h\x1b[?1006h';
/** Turn mouse reporting off again. */
export const MOUSE_OFF = '\x1b[?1006l\x1b[?1000l';

export type WheelDirection = 'up' | 'down';

/**
 * The wheel direction of an input sequence.
 *
 * Both the raw sequence (`ESC [ < 64 ; 10 ; 5 M`) and the form the terminal
 * sends after the escape byte was stripped (`[ < 64 ; 10 ; 5 M`) are
 * accepted, because different terminals — and different input layers — pass
 * the sequence on differently.
 */
export function parseWheelEvent(data: string): WheelDirection | null {
  if (!data) return null;
  const match = /^(?:\x1b)?\[?<?(64|65);\d+;\d+[Mm]$/.exec(data.trim());
  if (!match) return null;
  return match[1] === '64' ? 'up' : 'down';
}

/**
 * True when the input is a mouse report of any kind.
 *
 * Clicks are not used by the interface, but they must not be typed into the
 * prompt either, so every SGR mouse sequence is swallowed.
 */
export function isMouseEvent(data: string): boolean {
  if (!data) return false;
  return /^(?:\x1b)?\[?<?\d+;\d+;\d+[Mm]$/.test(data.trim());
}

/** Remove every mouse sequence from a chunk of typed text. */
export function stripMouseEvents(data: string): string {
  if (!data) return data;
  return data.replace(/(?:\x1b)?\[?<?\d+;\d+;\d+[Mm]/g, '');
}
