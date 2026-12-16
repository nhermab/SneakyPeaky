/*
 * Copyright (c) 2026 Nick Hermans UZ Leuven
 * SPDX-License-Identifier: MIT
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { toModelInput } from '../src/core/preprocess.js';
import { numbers, stackGeometry as ctGeometry } from '../src/core/geometry.js';
import { locateLandmarks } from '../src/core/locate.js';
import { createRefiner } from '../src/core/refiner.js';
import { landmarkBands as spectrum, railRegions as chapters, bandsAt } from '../src/core/regions.js';
import { LANDMARKS } from '../src/core/landmarks.js';

const locate = (g, predict, known) => locateLandmarks(g, predict, { known });
const refinerModel = JSON.parse(readFileSync(new URL('../models/sneakypeaky-refiner.json', import.meta.url)));

const headers = Array.from({ length: 61 }, (_, i) => ({
  modality: 'CT', frameOfReferenceUid: '1.2.3', rows: 512, columns: 512, pixelSpacing: [0.75, 0.75],
  imagePositionPatient: [0, 0, i * 8], imageOrientationPatient: [1, 0, 0, 0, 1, 0],
}));

test('numbers() reads arrays, typed arrays and backslash strings', () => {
  assert.deepEqual(numbers('1\\0\\0'), [1, 0, 0]);
  assert.deepEqual(numbers(Float32Array.of(1, 2)), [1, 2]);
  assert.deepEqual(numbers(undefined), []);
});

test('only native axial CT stacks with one seek axis are eligible', () => {
  for (const change of [{ modality: 'MR' }, { derived: true }, { numberOfFrames: 2 },
    { imageOrientationPatient: [1, 0, 0, 0, 0, 1] }, { imagePositionPatient: [0, 0, 8] },
    { pixelSpacing: null }]) {
    assert.equal(ctGeometry([{ ...headers[0], ...change }, ...headers.slice(1)]), null);
  }
  assert.equal(ctGeometry([{ ...headers[0], seriesDescription: 'Topogram 0.6 T20f' }, ...headers.slice(1)]), null);
  const g = ctGeometry(headers);
  assert.equal(g.fovMm, 384);
  assert.equal(g.coverageMm, 480);
});

test('adaptive sampling spends at most three inferences and fuses them', async () => {
  const g = ctGeometry(headers);
  const calls = [];
  const landmarks = await locate(g, async i => {
    calls.push(i);
    const pred = new Float32Array(64);
    for (let k = 0; k < 16; k++) pred.set([-10, i * 8 - 360, i * 8 - 340, 90], k * 4);
    pred.set([-10, i * 8 - 400, i * 8 - 240, 15], 6 * 4); // heart
    return pred;
  });
  assert.ok(calls.length <= 3);
  assert.equal(landmarks.length, 1);
  assert.equal(landmarks[0].key, 'heart');
  assert.equal(landmarks[0].label, 'Heart');
  let count = 0;
  await locate(g, async () => { count++; return new Float32Array(64).fill(10); });
  assert.equal(count, 1);
  assert.deepEqual(await locate(g, async () => new Float32Array(64).fill(NaN)), []);
  assert.deepEqual(await locate(g, async () => null), []);
});

test('reversed stacks map to display indices', async () => {
  const g = ctGeometry(headers);
  const samples = new Map();
  await locate(g, async i => {
    const pred = new Float32Array(64);
    for (let k = 0; k < 16; k++) pred.set([-10, i * 8 - 360, i * 8 - 340, 90], k * 4);
    pred.set([-10, i * 8 - 400, i * 8 - 240, 15], 6 * 4);
    samples.set(i, pred);
    return pred;
  });
  const reverse = ctGeometry(headers.slice().reverse());
  const remapped = new Map([...samples].map(([i, pred]) => [60 - i, pred]));
  const after = await locate(reverse, () => assert.fail('repeat prediction'), remapped);
  assert.equal(after[0].displayIndex, 20);
});

test('windowing and downsampling give the expected bytes', () => {
  const image = toModelInput({ pixels: new Uint16Array(128 * 128).fill(1064), width: 128, height: 128, slope: 1, intercept: -1024 });
  assert.equal(image.length, 3 * 96 * 96);
  assert.deepEqual([0, 1, 2].map(c => Math.round(image[c * 96 * 96] * 255)), [236, 127, 76]);
});

function anchor(key, distance, radius = 40) {
  return { ...LANDMARKS.find(o => o.key === key), zMm: -distance, upperMm: -distance + radius, lowerMm: -distance - radius };
}
function span(first, last) {
  const positionsMm = Float64Array.from({ length: last - first + 1 }, (_, i) => -first - i);
  return { positionsMm, orderedIndices: Array.from(positionsMm.keys()) };
}
const whole = span(-60, 1050);
const anchors = [anchor('lungs', 283), anchor('liver', 461), anchor('hips_pelvis', 703)];

test('landmark bands interpolate, extrapolates and respects cropping', () => {
  const bands = spectrum(anchors, whole);
  assert.equal(bands.find(b => b.key === 'brain_head').center, 60);
  assert.equal(bands.find(b => b.key === 'heart').inferred, true);
  assert.equal(bands.find(b => b.key === 'lungs').inferred, false);
  assert.equal(bands.find(b => b.key === 'legs').label, 'Legs');
  for (const b of bands) {
    assert.ok(b.start <= b.center && b.center <= b.end);
    assert.ok(bandsAt(bands, b.center).includes(b));
  }
  const cropped = spectrum(anchors.slice(0, 2), span(190, 520));
  assert.ok(!cropped.some(b => ['brain_head', 'legs', 'hips_pelvis'].includes(b.key)));
  assert.deepEqual(spectrum([], whole), []);
});

test('a scan starting in the brain keeps a head region at its top', () => {
  // First image 20 mm below the vertex reference; neck detected 150 mm lower.
  const geometry = span(150, 900);
  const bands = spectrum([anchor('neck_thyroid', 300), anchor('liver', 461), anchor('hips_pelvis', 703)], geometry);
  const head = bands.find(b => b.key === 'brain_head');
  assert.ok(head && head.inferred);
  assert.equal(head.start, 0);
  assert.deepEqual(chapters(bands, geometry)[0].label, 'Head');
  // A chest scan starting at the thoracic inlet gets no head.
  const chest = spectrum([anchor('neck_thyroid', 190), anchor('liver', 461)], span(170, 560));
  assert.ok(!chest.some(b => b.key === 'brain_head'));
});

test('rail regions are contiguous, English and mirror on reversed stacks', () => {
  const bands = spectrum(anchors, whole);
  const overview = chapters(bands, whole);
  assert.deepEqual(overview.map(r => r.label), ['Head', 'Neck', 'Chest', 'Abdomen', 'Pelvis', 'Legs']);
  for (let i = 1; i < overview.length; i++) assert.equal(overview[i - 1].end + 1, overview[i].start);
  const last = whole.positionsMm.length - 1;
  const mirror = b => ({ ...b, start: last - b.end, end: last - b.start, center: last - b.center });
  const reversed = chapters(bands.map(mirror), { ...whole, orderedIndices: whole.orderedIndices.slice().reverse() });
  assert.deepEqual(reversed, overview.map(mirror).reverse());

  const abdomen = span(410, 590);
  const detail = chapters(spectrum([anchor('liver', 461), anchor('spleen', 465),
    anchor('kidneys', 500), anchor('aortic_bifurcation', 547)], abdomen), abdomen);
  assert.deepEqual(detail.map(r => r.label), ['Liver', 'Kidneys', 'Aortic bifurcation']);
});

test('the refiner moves reliable landmarks by at most 15 mm and keeps the rest', () => {
  const refine = createRefiner(refinerModel);
  const g = ctGeometry(headers);
  const estimates = LANDMARKS.map((l, k) => ({
    key: l.key, zMm: 400 - k * 20, upperMm: 410 - k * 20, lowerMm: 390 - k * 20, seen: k % 3 === 0,
    reliable: k % 2 === 0, orderedIndex: 0, displayIndex: 0,
  }));
  const observations = [100, 240, 380].map(zMm => ({
    zMm, prediction: Float32Array.from({ length: 64 }, (_, i) => ((i * 37) % 23) - 11),
  }));
  const refined = refine(estimates, observations, g);
  refined.forEach((r, k) => {
    if (!estimates[k].reliable) return assert.equal(r, estimates[k]);
    assert.ok(Math.abs(r.zMm - estimates[k].zMm) <= 15);
    assert.equal(g.orderedIndices[r.orderedIndex], r.displayIndex);
  });
  assert.equal(refine(estimates, observations.slice(0, 1), g), estimates);
});
