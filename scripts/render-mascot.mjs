#!/usr/bin/env node
/**
 * The mascot renderer.
 *
 * The mascot is a PNG with its background removed. A terminal cannot show a
 * PNG, but it can show coloured half blocks: `▀` paints its top half with the
 * foreground colour and its bottom half with the background colour, so one
 * character cell carries two pixels.
 *
 * This script turns the PNG into that grid and writes it as a TypeScript
 * module, so the app never decodes an image at runtime and never needs a
 * native dependency:
 *
 *   node scripts/render-mascot.mjs assets/veronica-mascot.png 12
 *
 * The output is committed. Re-run the script when the artwork changes; the
 * tests compare the generated file with the script's output, so a hand edit
 * cannot slip in.
 *
 * The PNG decoder below is deliberately small and only understands what the
 * artwork needs: 8-bit RGB or RGBA, non-interlaced. Everything else is
 * refused with a clear message rather than decoded wrongly.
 */
import {readFileSync, writeFileSync} from 'node:fs';
import {inflateSync} from 'node:zlib';
import path from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');

/** How many colours the palette holds. */
const PALETTE_SIZE = 14;

/** A pixel below this alpha is background, not ink. */
const ALPHA_FLOOR = 24;

/** A half block needs at least this much coverage to count as painted. */
const COVERAGE_FLOOR = 0.34;

/**
 * Decode a PNG into raw pixels.
 *
 * @param {Buffer} buffer the file
 * @returns {{width: number, height: number, channels: number, pixels: Buffer}}
 */
export function decodePng(buffer) {
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  if (!buffer.subarray(0, 8).equals(signature)) {
    throw new Error('That file is not a PNG.');
  }

  let offset = 8;
  let header = null;
  const data = [];

  while (offset < buffer.length) {
    const length = buffer.readUInt32BE(offset);
    const type = buffer.toString('ascii', offset + 4, offset + 8);
    const chunk = buffer.subarray(offset + 8, offset + 8 + length);
    offset += 12 + length;

    if (type === 'IHDR') {
      header = {
        width: chunk.readUInt32BE(0),
        height: chunk.readUInt32BE(4),
        depth: chunk[8],
        colorType: chunk[9],
        interlace: chunk[12],
      };
    } else if (type === 'IDAT') {
      data.push(chunk);
    } else if (type === 'IEND') {
      break;
    }
  }

  if (!header) throw new Error('The PNG has no header.');
  if (header.depth !== 8) throw new Error(`Only 8-bit PNGs are supported (this one is ${header.depth}-bit).`);
  if (header.interlace !== 0) throw new Error('Interlaced PNGs are not supported.');
  const channels = header.colorType === 6 ? 4 : header.colorType === 2 ? 3 : 0;
  if (!channels) throw new Error(`Only RGB and RGBA PNGs are supported (colour type ${header.colorType}).`);

  const raw = inflateSync(Buffer.concat(data));
  const {width, height} = header;
  const stride = width * channels;
  const pixels = Buffer.alloc(stride * height);

  let source = 0;
  for (let row = 0; row < height; row += 1) {
    const filter = raw[source];
    source += 1;
    const line = raw.subarray(source, source + stride);
    source += stride;
    const out = pixels.subarray(row * stride, (row + 1) * stride);
    const prior = row > 0 ? pixels.subarray((row - 1) * stride, row * stride) : null;

    for (let index = 0; index < stride; index += 1) {
      const left = index >= channels ? out[index - channels] : 0;
      const up = prior ? prior[index] : 0;
      const upperLeft = prior && index >= channels ? prior[index - channels] : 0;
      let value = line[index];

      if (filter === 1) value += left;
      else if (filter === 2) value += up;
      else if (filter === 3) value += Math.floor((left + up) / 2);
      else if (filter === 4) {
        const p = left + up - upperLeft;
        const pa = Math.abs(p - left);
        const pb = Math.abs(p - up);
        const pc = Math.abs(p - upperLeft);
        value += pa <= pb && pa <= pc ? left : pb <= pc ? up : upperLeft;
      } else if (filter !== 0) {
        throw new Error(`Unknown PNG filter ${filter}.`);
      }

      out[index] = value & 0xff;
    }
  }

  return {width, height, channels, pixels};
}

/** The alpha of one pixel. */
function alphaAt(image, x, y) {
  if (image.channels === 4) return image.pixels[(y * image.width + x) * 4 + 3];
  return 255;
}

/** The bounding box of everything that is not background. */
function inkBounds(image) {
  let minX = image.width;
  let minY = image.height;
  let maxX = -1;
  let maxY = -1;

  for (let y = 0; y < image.height; y += 1) {
    for (let x = 0; x < image.width; x += 1) {
      if (alphaAt(image, x, y) <= ALPHA_FLOOR) continue;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }

  if (maxX < 0) throw new Error('The image is empty — nothing to draw.');
  return {minX, minY, maxX, maxY};
}

/**
 * Average a region of the image into one pixel.
 *
 * The colours are weighted by their alpha, so the edge of the artwork does not
 * darken into the background.
 */
function averageRegion(image, x0, y0, x1, y1) {
  let r = 0;
  let g = 0;
  let b = 0;
  let weight = 0;
  let covered = 0;
  let counted = 0;

  for (let y = y0; y < y1; y += 1) {
    for (let x = x0; x < x1; x += 1) {
      counted += 1;
      const alpha = alphaAt(image, x, y);
      if (alpha <= ALPHA_FLOOR) continue;
      const index = (y * image.width + x) * image.channels;
      const a = alpha / 255;
      r += image.pixels[index] * a;
      g += image.pixels[index + 1] * a;
      b += image.pixels[index + 2] * a;
      weight += a;
      covered += 1;
    }
  }

  if (weight === 0) return {r: 0, g: 0, b: 0, coverage: 0};
  return {
    r: Math.round(r / weight),
    g: Math.round(g / weight),
    b: Math.round(b / weight),
    coverage: covered / counted,
  };
}

function toHex(value) {
  return Math.max(0, Math.min(255, value)).toString(16).padStart(2, '0').toUpperCase();
}

function colourOf(pixel) {
  return `#${toHex(pixel.r)}${toHex(pixel.g)}${toHex(pixel.b)}`;
}

function distance(a, b) {
  return (a.r - b.r) ** 2 + (a.g - b.g) ** 2 + (a.b - b.b) ** 2;
}

/**
 * Reduce the colours to a small palette.
 *
 * The most common colours win a slot; every other colour is mapped to the
 * nearest one. The result keeps the file small and the drawing readable.
 */
function buildPalette(pixels, size) {
  const counts = new Map();
  for (const pixel of pixels) {
    if (pixel.coverage < COVERAGE_FLOOR) continue;
    const hex = colourOf(pixel);
    const entry = counts.get(hex);
    if (entry) entry.count += 1;
    else counts.set(hex, {hex, pixel, count: 1});
  }

  const entries = [...counts.values()].sort((a, b) => b.count - a.count).slice(0, size);
  const palette = entries.map((entry) => entry.pixel);
  return {palette, hexes: entries.map((entry) => entry.hex)};
}

function nearest(palette, pixel) {
  let best = palette[0];
  let bestDistance = Number.POSITIVE_INFINITY;
  for (const candidate of palette) {
    const d = distance(candidate, pixel);
    if (d < bestDistance) {
      bestDistance = d;
      best = candidate;
    }
  }
  return best;
}

/**
 * Draw the image as a grid of half blocks.
 *
 * One character cell holds two pixels: the top one in the foreground colour,
 * the bottom one in the background colour. A half that is mostly background is
 * dropped, so the artwork keeps its shape instead of becoming a grey square.
 */
export function renderMascot(image, columns) {
  const bounds = inkBounds(image);
  const sourceWidth = bounds.maxX - bounds.minX + 1;
  const sourceHeight = bounds.maxY - bounds.minY + 1;
  const width = Math.max(1, Math.floor(columns));
  // A character cell is twice as tall as it is wide, so the drawing needs two
  // pixel rows per text row.
  const pixelRows = Math.max(2, Math.round((sourceHeight / sourceWidth) * width * 2) & ~1);
  const height = pixelRows / 2;

  // One pixel per text row and a half: `pixels[row][column]`.
  //
  // Every region is clamped to the image, so the last row of the drawing never
  // reads past the bottom of the PNG (which would average in `undefined` and
  // produce a colour of `#NaNNaNNaN`).
  const pixels = [];
  for (let row = 0; row < pixelRows; row += 1) {
    const line = [];
    for (let column = 0; column < width; column += 1) {
      const x0 = bounds.minX + Math.floor((column * sourceWidth) / width);
      const x1 = Math.min(image.width, bounds.minX + Math.max(x0 - bounds.minX + 1, Math.floor(((column + 1) * sourceWidth) / width)));
      const y0 = bounds.minY + Math.floor((row * sourceHeight) / pixelRows);
      const y1 = Math.min(image.height, bounds.minY + Math.max(y0 - bounds.minY + 1, Math.floor(((row + 1) * sourceHeight) / pixelRows)));
      line.push(averageRegion(image, x0, y0, Math.max(x0 + 1, x1), Math.max(y0 + 1, y1)));
    }
    pixels.push(line);
  }

  const {palette} = buildPalette(pixels.flat(), PALETTE_SIZE);
  const rows = [];

  for (let row = 0; row < height; row += 1) {
    const cells = [];
    for (let column = 0; column < width; column += 1) {
      const top = pixels[row * 2][column];
      const bottom = pixels[row * 2 + 1][column];
      const topPainted = top.coverage >= COVERAGE_FLOOR;
      const bottomPainted = bottom.coverage >= COVERAGE_FLOOR;

      if (!topPainted && !bottomPainted) {
        cells.push({char: ' '});
      } else if (topPainted && bottomPainted) {
        cells.push({char: '▀', fg: colourOf(nearest(palette, top)), bg: colourOf(nearest(palette, bottom))});
      } else if (topPainted) {
        cells.push({char: '▀', fg: colourOf(nearest(palette, top))});
      } else {
        cells.push({char: '▄', fg: colourOf(nearest(palette, bottom))});
      }
    }
    rows.push(cells);
  }

  return {rows, width, height, bounds, sourceWidth, sourceHeight};
}

/** The module the app imports. */
export function moduleSource(mascot) {
  const rows = mascot.rows
    .map((row) => {
      const cells = row
        .map((cell) => {
          const parts = [`char: ${JSON.stringify(cell.char)}`];
          if (cell.fg) parts.push(`fg: ${JSON.stringify(cell.fg)}`);
          if (cell.bg) parts.push(`bg: ${JSON.stringify(cell.bg)}`);
          return `{${parts.join(', ')}}`;
        })
        .join(', ');
      return `  [${cells}],`;
    })
    .join('\n');

  return `/**
 * The mascot.
 *
 * The artwork is a PNG with its background removed, drawn next to the
 * wordmark. A terminal cannot show a PNG, so the picture is reduced to
 * half blocks: one character cell carries two pixels — the top one in the
 * foreground colour, the bottom one in the background colour.
 *
 * This file is generated by \`scripts/render-mascot.mjs\` from
 * \`assets/veronica-mascot.png\`. Do not edit it by hand; run the script.
 */

/** One half block: the character and the colours of its two halves. */
export interface MascotCell {
  /** The block character: \`▀\`, \`▄\` or a space. */
  char: string;
  /** The colour of the top half, as a hex string. */
  fg?: string;
  /** The colour of the bottom half, as a hex string. */
  bg?: string;
}

/** How many columns the mascot occupies. */
export const MASCOT_WIDTH = ${mascot.width};

/** How many rows the mascot occupies. */
export const MASCOT_HEIGHT = ${mascot.height};

/** The drawing, one entry per row. */
export const MASCOT_ROWS: readonly (readonly MascotCell[])[] = [
${rows}
];
`;
}

/**
 * Write the module.
 *
 * This only runs when the script is started directly. The tests import the
 * renderer to compare their output with the committed file, and an import must
 * never write to the working tree.
 */
function main(argv) {
  const source = argv[2] ?? path.join(ROOT, 'assets', 'veronica-mascot.png');
  const columns = Number.parseInt(argv[3] ?? '10', 10);
  const target = path.join(ROOT, 'src', 'ui', 'mascot.ts');

  if (!Number.isFinite(columns) || columns < 1) {
    throw new Error(`"${argv[3]}" is not a number of columns.`);
  }

  const image = decodePng(readFileSync(source));
  const mascot = renderMascot(image, columns);
  writeFileSync(target, moduleSource(mascot));

  const painted = mascot.rows.flat().filter((cell) => cell.char !== ' ').length;
  process.stdout.write(
    `${path.relative(ROOT, source)}: ${image.width}x${image.height} ` +
      `(${image.channels === 4 ? 'RGBA' : 'RGB'}) → ${mascot.width}x${mascot.height} cells, ` +
      `${painted} painted, ink box ${mascot.bounds.minX},${mascot.bounds.minY}–${mascot.bounds.maxX},${mascot.bounds.maxY}\n`,
  );
  process.stdout.write(`${path.relative(ROOT, target)} written\n`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv);
}
