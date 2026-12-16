/*
 * Copyright (c) 2026 Nick Hermans UZ Leuven
 * SPDX-License-Identifier: MIT
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { layoutLabels, indexToPx, pxToIndex, spanPx } from '../src/ui/layout.js';

test('index and pixel mapping follows the OHIF scrollbar partition', () => {
  assert.deepEqual(spanPx(0, 9, 100, 500), { top: 0, bottom: 50 });
  assert.equal(indexToPx(0, 100, 500), 2.5);
  assert.equal(pxToIndex(2.5, 100, 500), 0);
  assert.equal(pxToIndex(499.9, 100, 500), 99);
  assert.equal(pxToIndex(-5, 100, 500), 0);
  assert.equal(pxToIndex(900, 100, 500), 99);
  for (let i = 0; i < 100; i++) assert.equal(pxToIndex(indexToPx(i, 100, 500), 100, 500), i);
});

const regions = [
  { label: 'Head', start: 0, end: 39, center: 20, inferred: true },
  { label: 'Neck', start: 40, end: 44, center: 42, inferred: false },
  { label: 'Chest', start: 45, end: 120, center: 80, inferred: false },
  { label: 'Abdomen', start: 121, end: 200, center: 160, inferred: false },
];

function overlaps(entries, labelHeight = 16) {
  const shown = entries.filter(e => e.visible).sort((a, b) => a.y - b.y);
  for (let i = 1; i < shown.length; i++) {
    if (shown[i].y - shown[i - 1].y < labelHeight) return true;
  }
  return false;
}

test('labels never overlap and stay on the track', () => {
  for (const height of [60, 120, 300, 800]) {
    const placed = layoutLabels(regions, { total: 201, height });
    assert.equal(overlaps(placed), false, `height ${height}`);
    for (const e of placed.filter(p => p.visible)) {
      assert.ok(e.y >= 8 && e.y <= height - 8);
    }
  }
});

test('all labels fit on a tall track, centred on their chapter when possible', () => {
  const placed = layoutLabels(regions, { total: 201, height: 800 });
  assert.ok(placed.every(p => p.visible));
  const chest = placed.find(p => p.region.label === 'Chest');
  assert.ok(Math.abs(chest.y - (chest.top + chest.bottom) / 2) < 1);
});

test('the current chapter wins on a crowded track', () => {
  const placed = layoutLabels(regions, { total: 201, height: 40, active: regions[1] });
  assert.equal(placed.find(p => p.region.label === 'Neck').visible, true);
});

test('detected chapters win over inferred ones', () => {
  const placed = layoutLabels(regions.slice(0, 2), { total: 45, height: 20 });
  assert.equal(placed.find(p => p.region.label === 'Neck').visible, true);
  assert.equal(placed.find(p => p.region.label === 'Head').visible, false);
});

test('labels avoid obstacles such as the viewport corner text', () => {
  const placed = layoutLabels(regions, { total: 201, height: 800, obstacles: [{ top: 0, bottom: 90 }] });
  for (const e of placed.filter(p => p.visible)) assert.ok(e.y - 8 >= 90);
  assert.equal(overlaps(placed), false);
});

test('a track shorter than one label shows none', () => {
  assert.ok(layoutLabels(regions, { total: 201, height: 10 }).every(p => !p.visible));
});
