/**
 * The cloud mark.
 *
 * The old welcome screen carried a picture of a mascot in a box of its own.
 * The user asked for that picture to go and for a cloud instead — something
 * that reads as "an agent that lives in the terminal", not a character. The
 * mark is plain block art, so it survives every font and needs no image
 * decoder at runtime.
 *
 * Every row is exactly `CLOUD_WIDTH` columns wide. `CloudMark` colours the
 * rows from sky blue to violet, the same cool ramp as the top of the screen.
 */
export const CLOUD_WIDTH = 22;
export const CLOUD_HEIGHT = 10;

/** The cloud, one string per row. `#` is ink; every row is 22 columns. */
export const CLOUD_ART: readonly string[] = [
  '        ######        ',
  '     ##########       ',
  '   ##############     ',
  '  ##################  ',
  ' #################### ',
  '######################',
  '######################',
  ' #################### ',
  '  ##################  ',
  '     ##########       ',
];

/** The colour of each row, top to bottom. */
export const CLOUD_COLORS: readonly string[] = [
  '#7DD3FC',
  '#60A5FA',
  '#60A5FA',
  '#818CF8',
  '#A78BFA',
  '#C084FC',
  '#C084FC',
  '#A78BFA',
  '#818CF8',
  '#60A5FA',
];

/** The cloud with ink and space, cut to a width if the caller is narrower. */
export function cloudRows(width = CLOUD_WIDTH, height = CLOUD_HEIGHT): string[] {
  const columns = Math.max(0, Math.floor(width));
  return CLOUD_ART.slice(0, Math.max(0, Math.floor(height))).map((row) =>
    row.slice(0, Math.min(columns, CLOUD_WIDTH)),
  );
}
