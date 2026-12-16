/*
 * Copyright (c) 2026 Nick Hermans UZ Leuven
 * SPDX-License-Identifier: MIT
 */
/**
 * A synthetic axial "CT slice" in HU: an elliptical body with two aerated
 * lungs, a soft-tissue mediastinum and a bony spine. Fully synthetic, no
 * patient data; used to check the runtime against the reference ONNX Runtime.
 */
export function phantom(size = 256) {
  const pixels = new Int16Array(size * size);
  const c = size / 2;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (x - c) / (size * 0.42), dy = (y - c) / (size * 0.3);
      let hu = -1000;
      if (dx * dx + dy * dy <= 1) {
        hu = 40 + ((x * 7 + y * 13) % 11) - 5;
        for (const side of [-1, 1]) {
          const lx = (x - c - side * size * 0.17) / (size * 0.13), ly = (y - c + size * 0.02) / (size * 0.2);
          if (lx * lx + ly * ly <= 1) hu = -850;
        }
        const sx = (x - c) / (size * 0.05), sy = (y - c - size * 0.2) / (size * 0.05);
        if (sx * sx + sy * sy <= 1) hu = 700;
      }
      pixels[y * size + x] = hu + 1024; // stored values, intercept -1024
    }
  }
  return { pixels, width: size, height: size, slope: 1, intercept: -1024, fov: 350, span: 420 };
}
