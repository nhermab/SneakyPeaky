/**
 * Copyright (c) 2026 Nick Hermans UZ Leuven
 * SPDX-License-Identifier: MIT
 *
 * Which images to run the model on, and how to combine its answers.
 *
 * For each landmark the model returns, relative to the image it saw:
 * [visibility logit, distance to upper edge, distance to lower edge, uncertainty],
 * distances in mm toward the feet. Answers from several images are combined
 * by inverse variance; a landmark seen on an image pins its range to that image.
 */
import { LANDMARKS } from './landmarks.js';

export const SETTINGS = {
  maxImages: 3,
  minSeparationMm: 35,
  seenThreshold: 0.65, // visibility that counts as "seen on this image"
  inScanThreshold: 0.78,
  landingThreshold: 0.65,
  settledLanding: 0.88, // stop sampling a landmark once its landing chance reaches this
  correlation: 0.35, // between the errors of different images
};

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const logistic = x => 1 / (1 + Math.exp(-clamp(x, -20, 20)));

/** Standard normal CDF (Abramowitz & Stegun 7.1.26). */
function phi(x) {
  const z = Math.abs(x) / Math.SQRT2;
  const t = 1 / (1 + 0.3275911 * z);
  const poly = ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t;
  const erf = 1 - poly * Math.exp(-z * z);
  return 0.5 * (1 + (x >= 0 ? erf : -erf));
}

function nearestOrdered(positionsMm, z) {
  let best = 0;
  for (let o = 1; o < positionsMm.length; o++) {
    if (Math.abs(positionsMm[o] - z) < Math.abs(positionsMm[best] - z)) best = o;
  }
  return best;
}

/** The first image: a guess from the series description, otherwise the middle. */
export function firstImage(geometry) {
  const n = geometry.positionsMm.length;
  if (n <= 1) return 0;
  const text = geometry.description.toUpperCase();
  const chest = /(CHEST|THORAX|THX)/.test(text);
  const abdomen = /ABD/.test(text);
  let fraction = 0.5;
  if (chest && /(ABD|PELV)/.test(text)) fraction = 0.45;
  else if (/(CHEST|THORAX|THX|LUNG|MED)/.test(text)) fraction = 0.55;
  else if (abdomen && (/PELV/.test(text) || geometry.coverageMm >= 350)) fraction = 0.35;
  else if (/(ABD|VEN|PORTA)/.test(text)) fraction = 0.4;
  return clamp(Math.round(fraction * (n - 1)), 0, n - 1);
}

/**
 * observations: [{ zMm, prediction }] where prediction has 16 x 4 numbers.
 * Returns one estimate per landmark (model order).
 */
export function combine(observations, geometry, settings = SETTINGS) {
  const pos = geometry.positionsMm;
  const top = pos[0];
  const bottom = pos[pos.length - 1];

  return LANDMARKS.map((landmark, k) => {
    const views = observations.map(({ zMm, prediction: p }) => {
      const visible = logistic(p[4 * k]);
      const sigma = Math.max(8, p[4 * k + 3]);
      return {
        zMm,
        visible,
        sigma,
        upper: zMm - p[4 * k + 1],
        lower: zMm - p[4 * k + 2],
        precision: (1 / (sigma * sigma)) * (visible > settings.seenThreshold ? 3 : 1),
      };
    });
    const total = views.reduce((s, v) => s + v.precision, 0);
    let upper = 0;
    let lower = 0;
    let spread = 0;
    let spread2 = 0;
    for (const v of views) {
      const w = v.precision / total;
      upper += w * v.upper;
      lower += w * v.lower;
      const ws = w * v.sigma;
      spread += ws;
      spread2 += ws * ws;
    }
    const seenAt = views.filter(v => v.visible >= settings.seenThreshold).map(v => v.zMm);
    const seen = seenAt.length > 0;
    const maxVisible = Math.max(0, ...views.map(v => v.visible));

    if (upper < lower) {
      const mid = (upper + lower) / 2;
      upper = mid + 10;
      lower = mid - 10;
    }
    let sigma = Math.sqrt(Math.max(spread2 + settings.correlation * (spread * spread - spread2), 25));
    let target = (upper + lower) / 2;
    if (seen) {
      const highest = Math.max(...seenAt);
      const lowest = Math.min(...seenAt);
      upper = Math.max(upper, highest + 5);
      lower = Math.min(lower, lowest - 5);
      target = (upper + lower) / 2;
      if (target > highest + 40 || target < lowest - 40) {
        target = seenAt.reduce((s, z) => s + z, 0) / seenAt.length;
      }
      sigma = Math.min(sigma, 18);
    }
    const placed = clamp(target, bottom, top);
    let inScan = phi((upper - bottom) / sigma) * phi((top - lower) / sigma);
    let landing = phi((upper - placed) / sigma) - phi((lower - placed) / sigma);
    if (seen) {
      inScan = Math.max(inScan, maxVisible);
      landing = Math.max(landing, 0.9);
    }
    const ordered = nearestOrdered(pos, placed);
    const centred = seen || (target >= bottom - 20 && target <= top + 20);
    return {
      key: landmark.key,
      label: landmark.label,
      color: landmark.color,
      orderedIndex: ordered,
      displayIndex: geometry.orderedIndices[ordered],
      zMm: placed,
      upperMm: upper,
      lowerMm: lower,
      sigmaMm: sigma,
      landing,
      inScan,
      seen,
      reliable: centred && inScan >= settings.inScanThreshold && landing >= settings.landingThreshold,
    };
  });
}

/** The next image (ordered index) that best resolves uncertain landmarks, or null. */
export function nextImage(estimates, geometry, usedOrdered, settings = SETTINGS) {
  const open = estimates.filter(e => e.inScan >= 0.4 && e.landing < settings.settledLanding && !e.seen);
  if (!open.length) return null;
  const pos = geometry.positionsMm;
  const used = [...usedOrdered].map(o => pos[o]);
  let best = null;
  let bestScore = -1;
  for (let o = 0; o < pos.length; o++) {
    if (usedOrdered.has(o) || used.some(z => Math.abs(pos[o] - z) < settings.minSeparationMm)) continue;
    let score = 0;
    for (const e of open) {
      const d = pos[o] - e.zMm;
      score += (1 - e.landing) * e.inScan * Math.exp((-0.5 * d * d) / (80 * 80));
    }
    if (score > bestScore) {
      bestScore = score;
      best = o;
    }
  }
  return best;
}
