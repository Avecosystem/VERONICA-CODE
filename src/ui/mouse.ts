/**
 * The mouse wheel.
 *
 * A terminal application that does not ask for mouse reports never sees the
 * wheel: the terminal scrolls its own scrollback instead, and the written
 * lines move up out of the window. That is exactly the "it scrolls the wrong
 * way" complaint this module fixes.
 *
 * The terminal is therefore asked to report mouse events. Three encodings are
 * in the wild, and the terminal decides which one it uses — not us:
 *
 * - **SGR (1006)** — the modern, unambiguous form:
 *
 *       ESC [ < 64 ; column ; row M   → wheel up
 *       ESC [ < 65 ; column ; row M   → wheel down
 *
 * - **X10 (1000)** — the old form that macOS Terminal.app still sends. The
 *   button number is the byte value minus 32, so the wheel arrives as three
 *   raw bytes behind an `ESC [ M`:
 *
 *       ESC [ M ` column row          → wheel up   (96 - 32 = 64)
 *       ESC [ M a column row          → wheel down (97 - 32 = 65)
 *
 * - **urxvt (1015)** — `ESC [ 64 ; column ; row M`, the SGR form without the
 *   `<`.
 *
 * All three are recognised, because a wheel that the parser does not
 * understand is a wheel that does nothing — and the raw bytes would end up in
 * the prompt box. The parser also survives a sequence that arrives in two
 * pieces, which is what happens when the terminal writes the escape byte and
 * the payload in separate reads.
 */

/** Turn mouse reporting on. */
export const MOUSE_ON = '\x1b[?1000h\x1b[?1006h';
/** Turn mouse reporting off again. */
export const MOUSE_OFF = '\x1b[?1006l\x1b[?1000l';

export type WheelDirection = 'up' | 'down';

/** The longest unfinished mouse sequence that is kept between two reads. */
const MAX_PENDING = 32;

/** SGR: `ESC [ < button ; column ; row M`. */
const SGR_FULL = /^(?:\x1b)?\[<(\d+);(\d+);(\d+)([Mm])/;
/** The same, but cut short — the rest of the sequence is still coming. */
const SGR_PART = /^(?:\x1b)?\[<\d*(?:;\d*){0,2}[Mm]?$/;
/** urxvt: `ESC [ button ; column ; row M`. */
const URXVT_FULL = /^(?:\x1b)?\[(\d+);(\d+);(\d+)([Mm])/;
const URXVT_PART = /^(?:\x1b)?\[\d*(?:;\d*){0,2}[Mm]?$/;
/** X10: `ESC [ M` followed by three raw bytes (button, column, row). */
const X10_FULL = /^(?:\x1b)?\[M(.)(.)(.)/s;
const X10_PART = /^(?:\x1b)?\[M.{0,3}$/s;

interface MouseMatch {
  /** The index behind the sequence. */
  end: number;
  /** The wheel direction, when the sequence is a wheel event. */
  wheel: WheelDirection | null;
}

export interface MouseChunk {
  /** The wheel direction of the chunk, if it contained a wheel event. */
  wheel: WheelDirection | null;
  /** The chunk without the mouse sequences. */
  text: string;
  /** The beginning of an unfinished sequence — feed it in with the next chunk. */
  pending: string;
}

/** The wheel direction of a button number. */
function directionOf(button: number): WheelDirection | null {
  if (button === 64) return 'up';
  if (button === 65) return 'down';
  return null;
}

/**
 * Try to read a mouse sequence at `start`.
 *
 * Returns `'partial'` when the data so far is the beginning of a sequence
 * whose payload has not arrived yet.
 */
function matchMouse(data: string, start: number): MouseMatch | 'partial' | null {
  const rest = data.slice(start);

  const sgr = SGR_FULL.exec(rest);
  if (sgr) {
    return {end: start + sgr[0].length, wheel: directionOf(Number(sgr[1]))};
  }

  const urxvt = URXVT_FULL.exec(rest);
  if (urxvt) {
    return {end: start + urxvt[0].length, wheel: directionOf(Number(urxvt[1]))};
  }

  const x10 = X10_FULL.exec(rest);
  if (x10) {
    const button = (x10[1] as string).charCodeAt(0) - 32;
    return {end: start + x10[0].length, wheel: directionOf(button)};
  }

  if (SGR_PART.test(rest) || URXVT_PART.test(rest) || X10_PART.test(rest)) return 'partial';
  return null;
}

/** The next place where a mouse sequence could start. */
function findCandidate(data: string, from: number): number {
  for (let index = from; index < data.length; index += 1) {
    const char = data[index];
    if (char === '\x1b') {
      if (data[index + 1] === '[') return index;
      continue;
    }
    if (char === '[') return index;
  }
  return -1;
}

/**
 * Read a chunk of terminal input.
 *
 * The mouse sequences are taken out of the chunk, the wheel direction is
 * reported, and a sequence that is still incomplete is handed back so the next
 * chunk can complete it.
 */
export function parseMouseChunk(data: string, pending = ''): MouseChunk {
  const combined = pending + data;
  let text = '';
  let wheel: WheelDirection | null = null;
  let rest = '';
  let index = 0;

  while (index < combined.length) {
    const candidate = findCandidate(combined, index);
    if (candidate < 0) {
      text += combined.slice(index);
      break;
    }
    text += combined.slice(index, candidate);
    const match = matchMouse(combined, candidate);
    if (match === null) {
      // Not a mouse sequence after all — keep the character and look further.
      text += combined[candidate];
      index = candidate + 1;
      continue;
    }
    if (match === 'partial') {
      rest = combined.slice(candidate);
      break;
    }
    if (match.wheel) wheel = match.wheel;
    index = match.end;
  }

  if (rest.length > MAX_PENDING) {
    // Something that is not a mouse sequence after all: give it back.
    text += rest;
    rest = '';
  }

  return {wheel, text, pending: rest};
}

/**
 * The wheel direction of an input sequence.
 *
 * Both the raw sequence (`ESC [ < 64 ; 10 ; 5 M`) and the form the terminal
 * sends after the escape byte was stripped (`[ < 64 ; 10 ; 5 M`) are
 * accepted, because different terminals — and different input layers — pass
 * the sequence on differently. The X10 form of macOS Terminal.app is
 * accepted as well.
 */
export function parseWheelEvent(data: string): WheelDirection | null {
  return parseMouseChunk(data).wheel;
}

/**
 * True when the input is a mouse report of any kind.
 *
 * Clicks are not used by the interface, but they must not be typed into the
 * prompt either, so every mouse sequence is swallowed.
 */
export function isMouseEvent(data: string): boolean {
  if (!data) return false;
  return parseMouseChunk(data).text !== data;
}

/** Remove every mouse sequence from a chunk of typed text. */
export function stripMouseEvents(data: string): string {
  if (!data) return data;
  return parseMouseChunk(data).text;
}
