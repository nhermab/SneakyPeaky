/*
 * Copyright (c) 2026 Nick Hermans UZ Leuven
 * SPDX-License-Identifier: MIT
 */
/**
 * Pure vertical layout for the anatomy rail. OHIF's slice scrollbar runs top
 * (first image) to bottom (last image) along the right edge of the viewport,
 * so the rail is a vertical strip beside it and chapter labels are horizontal
 * text to its left, centred on their chapter and spread so they never overlap.
 */

/**
 * Pixel span of display indices [start, end] on a track of `height` px that
 * holds `total` images, matching OHIF's SmartScrollbar partition: image i owns
 * rows floor(i*h/n) .. floor((i+1)*h/n).
 */
export function spanPx(start, end, total, height) {
  if (total <= 0 || height <= 0) return { top: 0, bottom: 0 };
  return { top: (start * height) / total, bottom: ((end + 1) * height) / total };
}

/** Centre of display index i in px along the track. */
export function indexToPx(index, total, height) {
  if (total <= 0) return 0;
  return ((index + 0.5) * height) / total;
}

/** Display index under a y offset in px along the track. */
export function pxToIndex(y, total, height) {
  if (total <= 0 || height <= 0) return 0;
  return Math.max(0, Math.min(total - 1, Math.floor((y / height) * total)));
}

/**
 * Choose which chapter labels to show and where.
 *
 * regions: [{ start, end, center, label, inferred }] in display indices.
 * options:
 *   total        number of images in the stack
 *   height       track height in px
 *   labelHeight  px reserved per label (default 16)
 *   gap          px kept free between labels (default 2)
 *   active       the region holding the current image (shown first)
 *   obstacles    [{ top, bottom }] px ranges on the track where no label may sit
 *                (for instance OHIF's corner overlay text)
 *
 * Returns one entry per region: { region, top, bottom, y, visible }.
 * `y` is the label's centre; it stays inside its chapter when the chapter is
 * tall enough and otherwise sits as close to the chapter's centre as it can.
 */
export function layoutLabels(regions, options) {
  const { total, height, labelHeight = 16, gap = 2, active = null, obstacles = [] } = options;
  const half = labelHeight / 2;
  const placed = regions.map(region => {
    const { top, bottom } = spanPx(region.start, region.end, total, height);
    return { region, top, bottom, y: (top + bottom) / 2, visible: false };
  });
  if (height < labelHeight) return placed;

  const occupied = obstacles.map(o => ({ top: o.top - gap, bottom: o.bottom + gap }));
  const free = (y) =>
    y - half >= 0 &&
    y + half <= height &&
    occupied.every(o => y + half <= o.top || y - half >= o.bottom);

  // The current chapter first, then detected before inferred, then taller.
  const order = [...placed].sort(
    (a, b) =>
      Number(b.region === active) - Number(a.region === active) ||
      Number(a.region.inferred) - Number(b.region.inferred) ||
      b.bottom - b.top - (a.bottom - a.top)
  );
  for (const entry of order) {
    const preferred = Math.max(half, Math.min(height - half, entry.y));
    // Try the centre, then step outward. A label may leave a short chapter
    // by at most one label height, so it still reads as belonging to it.
    const reach = Math.max(0, (entry.bottom - entry.top) / 2 - half) + labelHeight;
    let chosen = null;
    for (let step = 0; step <= reach; step += 2) {
      for (const y of step ? [preferred - step, preferred + step] : [preferred]) {
        if (free(y)) {
          chosen = y;
          break;
        }
      }
      if (chosen != null) break;
    }
    if (chosen == null) continue;
    entry.y = chosen;
    entry.visible = true;
    occupied.push({ top: chosen - half - gap, bottom: chosen + half + gap });
  }
  return placed;
}
