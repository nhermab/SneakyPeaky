/**
 * Copyright (c) 2026 Nick Hermans UZ Leuven
 * SPDX-License-Identifier: MIT
 */
import { combine, firstImage, nextImage, SETTINGS } from './sampling.js';

/**
 * Runs the model on at most three images, each chosen where the landmarks are
 * still most uncertain, and returns the reliable landmark estimates sorted by
 * display index.
 *
 * predict(displayIndex) resolves to 64 numbers (16 landmarks x 4) or null.
 * refine (optional) is the second-stage refiner from refiner.js.
 * known (optional) maps display index -> earlier prediction, to reuse.
 */
export async function locateLandmarks(geometry, predict, { refine = null, known = new Map() } = {}) {
  const observations = [];
  const used = new Set();
  for (const [displayIndex, prediction] of known) {
    const o = geometry.orderedIndices.indexOf(displayIndex);
    if (o < 0) return [];
    used.add(o);
    observations.push({ zMm: geometry.positionsMm[o], prediction });
  }
  let estimates = observations.length ? combine(observations, geometry) : [];
  let o = observations.length ? nextImage(estimates, geometry, used) : firstImage(geometry);
  while (o != null && used.size < SETTINGS.maxImages) {
    const prediction = await predict(geometry.orderedIndices[o]);
    if (!prediction || prediction.length !== 64 || !Array.from(prediction).every(Number.isFinite)) return [];
    used.add(o);
    observations.push({ zMm: geometry.positionsMm[o], prediction });
    estimates = combine(observations, geometry);
    o = nextImage(estimates, geometry, used);
  }
  if (refine && observations.length >= 2) estimates = refine(estimates, observations, geometry);
  return estimates.filter(e => e.reliable).sort((a, b) => a.displayIndex - b.displayIndex);
}
