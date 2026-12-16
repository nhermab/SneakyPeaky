/*
 * Copyright (c) 2026 Nick Hermans UZ Leuven
 * SPDX-License-Identifier: MIT
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { toModelInput } from '../src/core/preprocess.js';
import { phantom } from './phantom.mjs';

const modelPath = new URL('../models/sneakypeaky-landmarks.onnx', import.meta.url);
const reference = JSON.parse(readFileSync(new URL('./fixtures/phantom-reference.json', import.meta.url)));
const EXPECTED_SHA256 = 'ad6b114f58dde6ca3759f81bf294563fe21f50556296a3b13a1e91668a566cc4';

test('bundled model matches the checksum the runtime verifies', () => {
  const runtime = readFileSync(new URL('../src/runtime/model.js', import.meta.url), 'utf8');
  const hash = createHash('sha256').update(readFileSync(modelPath)).digest('hex');
  assert.equal(hash, EXPECTED_SHA256);
  assert.ok(runtime.includes(hash));
});

// onnxruntime-web is provided by OHIF; inside the OHIF monorepo it resolves
// from the workspace root. Standalone checkouts skip this check.
let ort = null;
try {
  ort = createRequire(import.meta.url)('onnxruntime-web');
} catch {
  ort = null;
}

test('onnxruntime-web reproduces the reference predictions', { skip: !ort && 'onnxruntime-web not installed' }, async () => {
  ort.env.wasm.numThreads = 1;
  const session = await ort.InferenceSession.create(readFileSync(modelPath), { executionProviders: ['wasm'] });
  const input = phantom();
  const image = new ort.Tensor('float32', toModelInput(input), [1, 3, 96, 96]);
  const meta = new ort.Tensor('float32', Float32Array.of(input.fov / 500, input.span / 500), [1, 2]);
  const { predictions } = await session.run({ image, meta });
  assert.deepEqual(predictions.dims, [1, 16, 4]);
  const got = Array.from(predictions.data);
  const worst = Math.max(...got.map((v, i) => Math.abs(v - reference.predictions[i])));
  assert.ok(worst < 0.05, `max abs difference ${worst}`);
});
