/*
 * Copyright (c) 2026 Nick Hermans UZ Leuven
 * SPDX-License-Identifier: MIT
 */
import { layoutLabels, indexToPx, pxToIndex, spanPx } from './layout.js';
import { bandsAt } from '../core/regions.js';

/**
 * The anatomy rail: a vertical strip just left of OHIF's slice scrollbar.
 *
 *  - Chapter segments (Head, Neck, Chest, ...) are stacked along the strip at
 *    the same height as the images they cover on the scrollbar.
 *  - Small pips at chapter boundaries mark where one region hands over to the
 *    next; landmark pips mark the estimated level of each detected landmark.
 *  - Labels sit horizontally to the left of the strip, centred on their
 *    chapter, and are thinned out so they never overlap each other or the
 *    viewport's corner text. The chapter holding the current image is always
 *    labelled and highlighted.
 *  - Hovering the strip shows which structures are estimated at that level;
 *    click or drag to go there. Clicking a label goes to its landmark.
 *
 * Plain DOM, no framework: it lives inside Cornerstone's viewport element and
 * must not re-render with React. Pointer events are taken only by the strip
 * and the labels, never by the image.
 */

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

export function createRail({ host, total, onSeek, labelsMinWidth = 220, getObstacles }) {
  const root = el('div', 'sp-rail');
  root.setAttribute('role', 'navigation');
  root.setAttribute('aria-label', 'Anatomy navigation');
  const track = el('div', 'sp-rail__track');
  const strip = el('div', 'sp-rail__strip');
  const pips = el('div', 'sp-rail__pips');
  const cursor = el('div', 'sp-rail__cursor');
  const hover = el('div', 'sp-rail__hover');
  const labels = el('div', 'sp-rail__labels');
  const tip = el('div', 'sp-rail__tip');
  tip.hidden = true;
  hover.hidden = true;
  track.append(strip, pips, cursor, hover);
  root.append(labels, track, tip);
  host.append(root);

  let bands = [];
  let regions = [];
  let segments = [];
  let current = 0;
  let active = null;
  let height = 0;
  let width = 0;
  let dragging = false;
  let destroyed = false;

  const stopAll = event => event.stopPropagation();
  // Cornerstone tools listen on the viewport element: keep rail input local.
  // Wheel events pass through, so scrolling over the rail still pages images.
  for (const type of ['mousedown', 'mouseup', 'click', 'dblclick', 'contextmenu',
    'touchstart', 'touchend', 'pointerdown', 'pointerup']) {
    labels.addEventListener(type, stopAll);
  }

  function paintSegments() {
    strip.replaceChildren();
    pips.replaceChildren();
    segments = regions.map((region, i) => {
      const { top, bottom } = spanPx(region.start, region.end, total, height || 1);
      const segment = el('span', 'sp-rail__segment');
      segment.style.top = `${(100 * region.start) / total}%`;
      segment.style.height = `${(100 * (region.end - region.start + 1)) / total}%`;
      segment.style.setProperty('--sp-color', region.color);
      if (region.inferred) segment.classList.add('is-inferred');
      if (region === active) segment.classList.add('is-current');
      strip.append(segment);
      if (i) {
        const boundary = el('i', 'sp-rail__boundary');
        boundary.style.top = `${(100 * region.start) / total}%`;
        pips.append(boundary);
      }
      return { region, segment, top, bottom };
    });
    // One pip per detected (model-estimated) landmark at its estimated level.
    for (const band of bands) {
      if (band.inferred) continue;
      const pip = el('i', 'sp-rail__pip');
      pip.style.top = `${(100 * (band.center + 0.5)) / total}%`;
      pip.style.setProperty('--sp-color', band.color);
      pip.title = band.label;
      pips.append(pip);
    }
  }

  function paintLabels() {
    labels.replaceChildren();
    const show = width >= labelsMinWidth && height >= 40;
    root.classList.toggle('is-compact', !show);
    if (!show) return;
    const obstacles = (getObstacles?.() || []).filter(o => o.bottom > 0 && o.top < height);
    const placed = layoutLabels(regions, { total, height, active, obstacles });
    for (const entry of placed) {
      if (!entry.visible) continue;
      const { region } = entry;
      const label = el('button', 'sp-rail__label');
      label.type = 'button';
      label.style.top = `${entry.y}px`;
      label.style.setProperty('--sp-color', region.color);
      label.textContent = (region.inferred ? '≈ ' : '') + region.label;
      label.title = `Go to ${region.label}${region.inferred ? ' (inferred from other landmarks)' : ' (model estimate)'}`;
      if (region === active) label.classList.add('is-current');
      // A leader line joins the label to its chapter when it had to move.
      const { top, bottom } = spanPx(region.start, region.end, total, height);
      if (entry.y < top || entry.y > bottom) label.classList.add('is-displaced');
      label.addEventListener('click', event => {
        event.preventDefault();
        onSeek(region.center);
      });
      labels.append(label);
    }
  }

  function paintCursor() {
    if (!height) return;
    cursor.style.top = `${indexToPx(current, total, height)}px`;
  }

  function measure() {
    const rect = track.getBoundingClientRect();
    height = rect.height;
    width = host.getBoundingClientRect().width;
    paintSegments();
    paintLabels();
    paintCursor();
  }

  const resize = new ResizeObserver(() => {
    if (!destroyed) measure();
  });
  resize.observe(host);
  resize.observe(track);

  function describe(index) {
    const names = bandsAt(bands, index).map(b => b.label + (b.inferred ? ' (inferred)' : ''));
    const region = regions.find(r => index >= r.start && index <= r.end);
    if (region) names.unshift(region.label);
    return [`Image ${index + 1} of ${total}`, ...new Set(names)].join(', ');
  }

  function showTip(index, y) {
    tip.replaceChildren();
    const head = el('div', 'sp-rail__tip-head', `Image ${index + 1} / ${total}`);
    tip.append(head);
    const here = bandsAt(bands, index);
    if (!here.length) {
      tip.append(el('div', 'sp-rail__tip-empty', 'No landmark estimated here'));
    }
    for (const band of here.slice(0, 6)) {
      const row = el('div', 'sp-rail__tip-row');
      row.style.setProperty('--sp-color', band.color);
      row.append(el('span', 'sp-rail__tip-name', band.label));
      row.append(el('small', '', band.inferred ? 'inferred' : 'estimated'));
      tip.append(row);
    }
    tip.hidden = false;
    hover.hidden = false;
    hover.style.top = `${indexToPx(index, total, height)}px`;
    const tipHeight = tip.offsetHeight || 60;
    const trackTop = track.offsetTop;
    tip.style.top = `${Math.max(0, Math.min(trackTop + height - tipHeight, trackTop + y - tipHeight / 2))}px`;
    root.classList.add('is-hovering');
  }

  function hideTip() {
    tip.hidden = true;
    hover.hidden = true;
    root.classList.remove('is-hovering');
  }

  function indexAt(event) {
    const rect = track.getBoundingClientRect();
    const y = event.clientY - rect.top;
    return { index: pxToIndex(y, total, rect.height), y };
  }

  track.addEventListener('pointerdown', event => {
    event.stopPropagation();
    event.preventDefault();
    dragging = true;
    track.setPointerCapture(event.pointerId);
    const { index, y } = indexAt(event);
    onSeek(index);
    showTip(index, y);
  });
  track.addEventListener('pointermove', event => {
    const { index, y } = indexAt(event);
    if (dragging) onSeek(index);
    showTip(index, y);
  });
  track.addEventListener('pointerup', event => {
    event.stopPropagation();
    dragging = false;
    track.releasePointerCapture?.(event.pointerId);
  });
  track.addEventListener('pointerleave', () => {
    if (!dragging) hideTip();
  });
  for (const type of ['mousedown', 'mouseup', 'click', 'dblclick', 'contextmenu', 'touchstart']) {
    track.addEventListener(type, stopAll);
  }

  return {
    element: root,
    setData(nextBands, nextRegions) {
      bands = nextBands;
      regions = nextRegions;
      active = regions.find(r => current >= r.start && current <= r.end) || null;
      root.classList.toggle('is-empty', !regions.length);
      measure();
      root.setAttribute('aria-description', describe(current));
    },
    setIndex(index) {
      if (index === current || !Number.isFinite(index)) return;
      current = index;
      paintCursor();
      const region = regions.find(r => index >= r.start && index <= r.end) || null;
      if (region !== active) {
        active = region;
        for (const s of segments) s.segment.classList.toggle('is-current', s.region === active);
        paintLabels();
      }
      root.setAttribute('aria-description', describe(index));
    },
    setVisible(visible) {
      root.hidden = !visible;
    },
    relayout: measure,
    destroy() {
      destroyed = true;
      resize.disconnect();
      root.remove();
    },
  };
}
