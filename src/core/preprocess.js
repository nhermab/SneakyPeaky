/**
 * Copyright (c) 2026 Nick Hermans UZ Leuven
 * SPDX-License-Identifier: MIT
 *
 * Turns one CT image into the model input: three HU windows (lung, soft
 * tissue, bone), each reduced to 96 x 96 bytes and scaled to 0..1.
 *
 * The order of operations is part of the model contract: window first, then
 * a separable triangle-filter reduction (rows, then columns) that rounds to
 * whole bytes after each pass.
 */

export const INPUT_SIZE = 96;

/** [lowest HU, width in HU] per channel. */
const WINDOWS = [
  [-1350, 1500],
  [-160, 400],
  [-500, 1800],
];

/** For each output sample: the first source sample and normalized triangle weights. */
function reductionKernels(sourceLength) {
  const ratio = sourceLength / INPUT_SIZE;
  const kernels = new Array(INPUT_SIZE);
  for (let i = 0; i < INPUT_SIZE; i++) {
    const centre = (i + 0.5) * ratio - 0.5;
    const first = Math.max(0, Math.ceil(centre - ratio));
    const last = Math.min(sourceLength - 1, Math.floor(centre + ratio));
    const weights = new Float64Array(last - first + 1);
    let total = 0;
    for (let j = first; j <= last; j++) {
      const w = Math.max(0, 1 - Math.abs(j - centre) / ratio);
      weights[j - first] = w;
      total += w;
    }
    for (let k = 0; k < weights.length; k++) weights[k] /= total;
    kernels[i] = { first, weights };
  }
  return kernels;
}

function apply(kernel, read) {
  let sum = 0;
  const { first, weights } = kernel;
  for (let k = 0; k < weights.length; k++) sum += weights[k] * read(first + k);
  return sum;
}

/**
 * image: { pixels, width, height, slope, intercept } with stored pixel values.
 * Returns Float32Array(3 * 96 * 96), channel-major.
 */
export function toModelInput({ pixels, width, height, slope, intercept }) {
  const across = reductionKernels(width);
  const down = reductionKernels(height);
  const bytes = new Uint8Array(width);
  const rows = new Uint8Array(height * INPUT_SIZE);
  const out = new Float32Array(3 * INPUT_SIZE * INPUT_SIZE);
  let o = 0;
  for (const [low, span] of WINDOWS) {
    for (let y = 0; y < height; y++) {
      const offset = y * width;
      for (let x = 0; x < width; x++) {
        const hu = Math.max(-1024, pixels[offset + x] * slope + intercept);
        bytes[x] = Math.floor(Math.min(255, Math.max(0, (hu - low) * 255 / span))) || 0;
      }
      for (let x = 0; x < INPUT_SIZE; x++) {
        rows[y * INPUT_SIZE + x] = Math.round(apply(across[x], j => bytes[j]));
      }
    }
    for (let y = 0; y < INPUT_SIZE; y++) {
      for (let x = 0; x < INPUT_SIZE; x++) {
        out[o++] = Math.round(apply(down[y], j => rows[j * INPUT_SIZE + x])) / 255;
      }
    }
  }
  return out;
}
