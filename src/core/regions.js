/**
 * Copyright (c) 2026 Nick Hermans UZ Leuven
 * SPDX-License-Identifier: MIT
 *
 * From landmark estimates (mm) to what the rail shows (display indices):
 *
 *  1. `bands`: one image range per landmark. Landmarks the model did not
 *     place are inferred from typical anatomy when at least two well
 *     separated landmarks fix the scale; a head and a legs range are added
 *     only when the scan really extends there.
 *  2. `regions`: contiguous, non-overlapping chapters for the rail. Long scans
 *     get body regions (Head ... Legs); short scans get individual landmarks.
 */
import { LANDMARKS, LEGS, REGIONS, SHORT_LABELS } from './landmarks.js';

const typical = Object.fromEntries(LANDMARKS.map(l => [l.key, l.typical]));
const HEAD_HALF_MM = 55;

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/**
 * Typical position (mm below vertex) -> scan position (mm), piecewise linear
 * through clusters of agreeing landmarks, or null when they disagree.
 */
function fitBodyAxis(estimates) {
  const anchors = estimates
    .map(e => ({ x: typical[e.key][0], y: -e.zMm }))
    .sort((a, b) => a.x - b.x);
  const slopes = [];
  anchors.forEach((a, i) => {
    for (const b of anchors.slice(i + 1)) {
      if (b.x - a.x >= 100) slopes.push((b.y - a.y) / (b.x - a.x));
    }
  });
  // Pairs with equal typical positions never qualify, so the order above is enough.
  if (!slopes.length) return null;
  const scale = median(slopes);
  if (scale < 0.55 || scale > 1.6) return null;
  const offset = median(anchors.map(a => a.y - scale * a.x));

  const clusters = [];
  for (const a of anchors) {
    if (Math.abs(a.y - (offset + scale * a.x)) > 65) continue; // outlier
    const current = clusters[clusters.length - 1];
    if (current && a.x - current[0].x <= 65) current.push(a);
    else clusters.push([a]);
  }
  const knots = clusters.map(c => ({ x: median(c.map(a => a.x)), y: median(c.map(a => a.y)) }));
  if (knots.length < 2 || knots.some((k, i) => i && k.y <= knots[i - 1].y)) return null;

  const zAt = x => {
    const right = knots.findIndex(k => k.x >= x);
    if (right <= 0) {
      const edge = right === 0 ? knots[0] : knots[knots.length - 1];
      return -(edge.y + scale * (x - edge.x));
    }
    const a = knots[right - 1];
    const b = knots[right];
    return -(a.y + ((b.y - a.y) * (x - a.x)) / (b.x - a.x));
  };
  return { zAt, scale, first: knots[0].x, last: knots[knots.length - 1].x };
}

/** Placed landmarks plus inferred ones, as { key, label, color, inferred, zMm, upperMm, lowerMm }. */
export function completeLandmarks(estimates, topMm, bottomMm) {
  const all = estimates.map(e => ({ ...e, inferred: false }));
  const placed = new Map(estimates.map(e => [e.key, e]));
  const axis = fitBodyAxis(estimates);
  const scale = axis?.scale || 1;
  const add = (landmark, zMm, half) =>
    all.push({ ...landmark, inferred: true, zMm, upperMm: zMm + half, lowerMm: zMm - half });

  if (axis) {
    for (const landmark of LANDMARKS) {
      if (placed.has(landmark.key) || landmark.key === 'brain_head') continue;
      const [x, extent] = landmark.typical;
      const z = axis.zAt(x);
      // Inside the scan, and not far beyond the anatomy that fixed the axis.
      if (z > topMm || z < bottomMm || x < axis.first - 270 || x > axis.last + 270) continue;
      add(landmark, z, (extent * axis.scale) / 2);
    }
  }

  // Legs: only with real coverage below the pelvis.
  const pelvis = placed.get('hips_pelvis');
  const hips = pelvis?.zMm ?? (axis && axis.last >= 450 ? axis.zAt(typical.hips_pelvis[0]) : null);
  if (hips != null) {
    const start = Math.min(hips - 80 * scale, pelvis?.lowerMm ?? Infinity);
    if (start - bottomMm >= 50 * scale) {
      all.push({ ...LEGS, inferred: true, upperMm: start, lowerMm: bottomMm, zMm: (start + bottomMm) / 2 });
    }
  }

  // Head: from the neck, or from the axis when it reaches high enough. A
  // scan that starts in the brain has the head's centre above its first
  // image; keep the head when its lower half reaches 15 mm into the scan.
  if (!all.some(l => l.key === 'brain_head')) {
    const neck = placed.get('neck_thyroid');
    const z = neck ? neck.zMm + (typical.neck_thyroid[0] - typical.brain_head[0]) * scale : axis?.zAt(0);
    const half = HEAD_HALF_MM * scale;
    if (z != null && z >= bottomMm && z - half <= topMm - 15 && (neck || axis?.first <= 305)) {
      add(LANDMARKS[0], z, half);
    }
  }
  return all;
}

/** Landmark ranges in display indices, sorted by start. */
export function landmarkBands(estimates, geometry) {
  const { positionsMm: pos, orderedIndices } = geometry;
  const last = pos.length - 1;
  const toDisplay = z => {
    let a = 0;
    let b = last;
    while (b - a > 1) {
      const mid = (a + b) >> 1;
      if (pos[mid] > z) a = mid;
      else b = mid;
    }
    return orderedIndices[Math.abs(pos[a] - z) <= Math.abs(pos[b] - z) ? a : b];
  };
  return completeLandmarks(estimates, pos[0], pos[last])
    .map(l => {
      const a = toDisplay(l.upperMm);
      const b = toDisplay(l.lowerMm);
      return {
        key: l.key,
        label: l.label,
        color: l.color,
        inferred: l.inferred,
        start: Math.min(a, b),
        end: Math.max(a, b),
        center: toDisplay(l.zMm),
      };
    })
    .sort((a, b) => a.start - b.start || b.end - a.end);
}

/**
 * Rail regions: contiguous display ranges covering all bands, head to feet in
 * display order. Each region keeps the key, colour and centre of the landmark
 * that represents it.
 */
export function railRegions(bands, geometry) {
  if (!bands.length) return [];
  const pos = geometry.positionsMm;
  const last = pos.length - 1;
  const flipped = geometry.orderedIndices[0] !== 0;
  // Work in ordered (head-first) indices; flip back at the end.
  const toOrdered = b =>
    flipped ? { ...b, start: last - b.end, end: last - b.start, center: last - b.center } : { ...b };
  const ordered = bands.map(toOrdered);
  const height = b => Math.abs(pos[b.start] - pos[b.end]);

  const groups = REGIONS.map(r => ({ ...r, members: ordered.filter(b => r.keys.includes(b.key)) }))
    .filter(g => g.members.length);
  const picked = [];
  for (const group of groups) {
    const members = [...group.members].sort(
      (a, b) => Number(a.inferred) - Number(b.inferred) || group.keys.indexOf(a.key) - group.keys.indexOf(b.key)
    );
    if (groups.length > 3) {
      picked.push({
        ...members[0],
        label: group.label,
        start: Math.min(...members.map(b => b.start)),
        end: Math.max(...members.map(b => b.end)),
      });
      continue;
    }
    // Short scan: up to three distinct levels per group; landmarks at almost
    // the same level (liver and spleen) collapse onto the first.
    const levels = [];
    for (const band of members) {
      const close = levels.some(
        p => Math.abs(pos[p.center] - pos[band.center]) < Math.max(12, Math.min(30, height(p) / 3, height(band) / 3))
      );
      if (close) continue;
      levels.push(band);
      if (levels.length === 3) break;
    }
    for (const band of levels) picked.push({ ...band, label: SHORT_LABELS[band.key] || band.label });
  }

  picked.sort((a, b) => pos[b.center] - pos[a.center] || Number(a.inferred) - Number(b.inferred));
  const regions = picked.filter((r, i) => !i || r.center !== picked[i - 1].center);

  // Split the covered range between neighbours halfway between their facing
  // edges (in mm), never past either neighbour's own centre.
  let next = Math.min(...ordered.map(b => b.start));
  const end = Math.max(...ordered.map(b => b.end));
  regions.forEach((region, i) => {
    const below = regions[i + 1];
    let stop = end;
    if (below) {
      const lowerEdge = Math.max(pos[below.center], pos[region.end]);
      const upperEdge = Math.min(pos[region.center], pos[below.start]);
      const boundary = (lowerEdge + upperEdge) / 2;
      stop = region.center;
      while (stop + 1 < below.center && pos[stop + 1] >= boundary) stop++;
    }
    region.start = next;
    region.end = stop;
    next = stop + 1;
  });

  if (!flipped) return regions;
  return regions.map(r => ({ ...r, start: last - r.end, end: last - r.start, center: last - r.center })).reverse();
}

/** Bands that contain a display index, nearest centre first. */
export function bandsAt(bands, index) {
  return bands
    .filter(b => index >= b.start && index <= b.end)
    .sort((a, b) => Math.abs(a.center - index) - Math.abs(b.center - index));
}
