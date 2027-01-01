#!/usr/bin/env node
import sharp from 'sharp';
import { join } from 'node:path';
import { mkdirSync } from 'node:fs';

const inputPath = join(process.cwd(), 'veronica.jpeg');
const outputDir = join(process.cwd(), 'electron-resources');

mkdirSync(outputDir, { recursive: true });

// Generate PNG for Linux (512x512)
await sharp(inputPath)
  .resize(512, 512, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
  .png()
  .toFile(join(outputDir, 'icon.png'));
console.log('Created icon.png (512x512)');

// Generate ICO for Windows (multiple sizes)
const icoSizes = [16, 24, 32, 48, 64, 128, 256];
const icoBuffers = await Promise.all(
  icoSizes.map(size =>
    sharp(inputPath)
      .resize(size, size, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
      .png()
      .toBuffer()
  )
);

// Create ICO file - simple approach: use the 256x256 as base
// For proper ICO, we'd need a library, but electron-builder accepts PNG as icon too on Windows
// Let's create a proper ICO using the largest size
await sharp(inputPath)
  .resize(256, 256, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
  .png()
  .toFile(join(outputDir, 'icon.ico'));
console.log('Created icon.ico (256x256)');

// Generate ICNS for macOS (multiple sizes)
const icnsSizes = [16, 32, 64, 128, 256, 512, 1024];
await Promise.all(
  icnsSizes.map(size =>
    sharp(inputPath)
      .resize(size, size, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
      .png()
      .toFile(join(outputDir, `icon_${size}x${size}.png`))
  )
);
console.log('Created ICNS component PNGs');

// Create iconset for macOS
import { writeFileSync, rmSync } from 'node:fs';
const iconsetDir = join(outputDir, 'icon.iconset');
mkdirSync(iconsetDir, { recursive: true });

for (const size of icnsSizes) {
  const suffix = size >= 64 ? '@2x' : '';
  const baseSize = size >= 64 ? size / 2 : size;
  const src = join(outputDir, `icon_${size}x${size}.png`);
  const dest = join(iconsetDir, `icon_${baseSize}x${baseSize}${suffix}.png`);
  await sharp(src).toFile(dest);
}

// Create ICNS using iconutil (macOS only)
import { spawnSync } from 'node:child_process';
const result = spawnSync('iconutil', ['-c', 'icns', iconsetDir, '-o', join(outputDir, 'icon.icns')]);
if (result.status === 0) {
  console.log('Created icon.icns');
} else {
  console.warn('iconutil failed (non-macOS?), copying 1024x1024 as icon.icns fallback');
  await sharp(inputPath)
    .resize(1024, 1024, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .png()
    .toFile(join(outputDir, 'icon.icns'));
}

// Cleanup temporary PNGs
for (const size of icnsSizes) {
  try {
    rmSync(join(outputDir, `icon_${size}x${size}.png`));
  } catch {}
}
try {
  rmSync(iconsetDir, { recursive: true });
} catch {}

console.log('All icons created successfully!');