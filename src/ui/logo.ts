/**
 * The wordmark.
 *
 * A small block font that draws the app name the way modern coding CLIs do:
 * a chunky pixel wordmark instead of a plain string. The art is plain text,
 * so it survives every terminal, every font and every colour scheme.
 */
export const LOGO_HEIGHT = 5;

/**
 * The glyphs. Five rows of five columns; `#` is ink and `.` is space.
 * Unknown characters fall back to the blank glyph so the width never moves.
 */
const GLYPHS: Record<string, readonly string[]> = {
  A: ['.###.', '#...#', '#...#', '#####', '#...#'],
  B: ['####.', '#...#', '####.', '#...#', '####.'],
  C: ['.####', '#....', '#....', '#....', '.####'],
  D: ['####.', '#...#', '#...#', '#...#', '####.'],
  E: ['#####', '#....', '####.', '#....', '#####'],
  F: ['#####', '#....', '####.', '#....', '#....'],
  G: ['.###.', '#....', '#..##', '#...#', '.###.'],
  H: ['#...#', '#...#', '#####', '#...#', '#...#'],
  I: ['#####', '..#..', '..#..', '..#..', '#####'],
  J: ['..###', '...#.', '...#.', '#..#.', '.##..'],
  K: ['#...#', '#..#.', '###..', '#..#.', '#...#'],
  L: ['#....', '#....', '#....', '#....', '#####'],
  M: ['#...#', '##.##', '#.#.#', '#...#', '#...#'],
  N: ['#...#', '##..#', '#.#.#', '#..##', '#...#'],
  O: ['.###.', '#...#', '#...#', '#...#', '.###.'],
  P: ['####.', '#...#', '####.', '#....', '#....'],
  Q: ['.###.', '#...#', '#...#', '#.#.#', '.#.#.'],
  R: ['####.', '#...#', '####.', '#..#.', '#...#'],
  S: ['.####', '#....', '.###.', '....#', '####.'],
  T: ['#####', '..#..', '..#..', '..#..', '..#..'],
  U: ['#...#', '#...#', '#...#', '#...#', '.###.'],
  V: ['#...#', '#...#', '#...#', '.#.#.', '..#..'],
  W: ['#...#', '#...#', '#.#.#', '##.##', '#...#'],
  X: ['#...#', '.#.#.', '..#..', '.#.#.', '#...#'],
  Y: ['#...#', '.#.#.', '..#..', '..#..', '..#..'],
  Z: ['#####', '...#.', '..#..', '.#...', '#####'],
  '0': ['.###.', '#..##', '#.#.#', '##..#', '.###.'],
  '1': ['..#..', '.##..', '..#..', '..#..', '#####'],
  '2': ['.###.', '#...#', '..##.', '.#...', '#####'],
  '3': ['#####', '...#.', '..##.', '....#', '####.'],
  '4': ['#..#.', '#..#.', '#####', '...#.', '...#.'],
  '5': ['#####', '#....', '####.', '....#', '####.'],
  '6': ['.###.', '#....', '####.', '#...#', '.###.'],
  '7': ['#####', '....#', '...#.', '..#..', '..#..'],
  '8': ['.###.', '#...#', '.###.', '#...#', '.###.'],
  '9': ['.###.', '#...#', '.####', '....#', '.###.'],
  ' ': ['...', '...', '...', '...', '...'],
};

/** The blank glyph used for characters the font does not know. */
const BLANK: readonly string[] = ['.....', '.....', '.....', '.....', '.....'];

function glyphFor(character: string): readonly string[] {
  return GLYPHS[character] ?? BLANK;
}

/**
 * Draw the text as a block wordmark.
 *
 * Every character becomes five columns wide and one column of padding is
 * inserted between two characters, so the art has a readable rhythm.
 */
export function renderLogo(text: string): string[] {
  const characters = [...text.toUpperCase()];
  if (characters.length === 0) return [];

  const rows: string[] = [];
  for (let row = 0; row < LOGO_HEIGHT; row += 1) {
    rows.push('');
  }

  characters.forEach((character, index) => {
    const glyph = glyphFor(character);
    for (let row = 0; row < LOGO_HEIGHT; row += 1) {
      const art = (glyph[row] ?? '.....').replace(/#/g, '█').replace(/\./g, ' ');
      rows[row] = `${rows[row] ?? ''}${art}${index < characters.length - 1 ? ' ' : ''}`;
    }
  });

  return rows;
}

/** How many columns the wordmark occupies. */
export function logoWidth(text: string): number {
  const rows = renderLogo(text);
  return rows[0]?.length ?? 0;
}

function hexToRgb(value: string): {r: number; g: number; b: number} {
  const hex = value.replace('#', '').trim();
  const full =
    hex.length === 3
      ? hex
          .split('')
          .map((character) => character + character)
          .join('')
      : hex.padEnd(6, '0').slice(0, 6);
  const number = Number.parseInt(full, 16);
  if (!Number.isFinite(number)) return {r: 255, g: 122, b: 24};
  return {
    r: (number >> 16) & 0xff,
    g: (number >> 8) & 0xff,
    b: number & 0xff,
  };
}

function toHex(value: number): string {
  return Math.max(0, Math.min(255, Math.round(value))).toString(16).padStart(2, '0').toUpperCase();
}

/**
 * A horizontal colour ramp from one hex colour to another.
 * The banner uses it so the wordmark fades from the brand colour to a warm
 * rose, the way the big banners of other coding CLIs do.
 */
export function gradientColors(count: number, from: string, to: string): string[] {
  const total = Math.max(1, Math.floor(count));
  const start = hexToRgb(from);
  const end = hexToRgb(to);
  const colors: string[] = [];
  for (let index = 0; index < total; index += 1) {
    const ratio = total === 1 ? 0 : index / (total - 1);
    colors.push(
      `#${toHex(start.r + (end.r - start.r) * ratio)}${toHex(start.g + (end.g - start.g) * ratio)}${toHex(
        start.b + (end.b - start.b) * ratio,
      )}`,
    );
  }
  return colors;
}

/** The brand ramp of the wordmark. */
export const LOGO_GRADIENT: readonly [string, string] = ['#FF7A18', '#FF3D71'];
