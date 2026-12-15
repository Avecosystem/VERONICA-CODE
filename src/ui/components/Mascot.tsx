import React from 'react';
import {Box, Text} from 'ink';
import {MASCOT_HEIGHT, MASCOT_ROWS, MASCOT_WIDTH, type MascotCell} from '../mascot.js';

export interface MascotProps {
  /** How many rows of the drawing to show — the whole picture by default. */
  height?: number;
}

/**
 * The mascot.
 *
 * The artwork is a PNG with its background removed, drawn at the side of the
 * welcome box. A terminal cannot show a PNG, so the picture is reduced to half
 * blocks: one character cell carries two pixels — the top one in the foreground
 * colour, the bottom one in the background colour.
 *
 * The drawing is generated into `src/ui/mascot.ts` by
 * `scripts/render-mascot.mjs`, so the app never decodes an image at runtime and
 * never needs a native dependency.
 */
export function Mascot({height = MASCOT_HEIGHT}: MascotProps): React.ReactElement {
  const rows = MASCOT_ROWS.slice(0, Math.max(0, Math.min(height, MASCOT_HEIGHT)));

  return (
    <Box flexDirection="column" width={MASCOT_WIDTH}>
      {rows.map((row, rowIndex) => (
        <Text key={rowIndex}>
          {row.map((cell: MascotCell, cellIndex: number) => (
            <Text key={cellIndex} color={cell.fg} backgroundColor={cell.bg}>
              {cell.char}
            </Text>
          ))}
        </Text>
      ))}
    </Box>
  );
}
