/*
 * Copyright (c) 2026 Nick Hermans UZ Leuven
 * SPDX-License-Identifier: MIT
 */
import { toModelInput } from '../core/preprocess.js';

/**
 * Loads ONNX Runtime Web from the viewer's own static files (OHIF copies
 * onnxruntime-web/dist to `<PUBLIC_URL>ort/`) and the bundled model, checks
 * the model's SHA-256 and runs one 96x96 slice at a time on one WASM thread.
 * Nothing is fetched from a CDN and no pixel leaves the browser.
 */

async function loadOrt(ortUrl) {
  const scope = typeof self !== 'undefined' ? self : globalThis;
  if (scope.ort?.InferenceSession) return scope.ort;
  // onnxruntime-web <= 1.18 ships a UMD script; newer versions an ES module.
  if (typeof scope.importScripts === 'function') {
    try {
      scope.importScripts(new URL('ort.wasm.min.js', ortUrl).href);
      if (scope.ort?.InferenceSession) return scope.ort;
    } catch {
      // fall through to the ES module build
    }
  }
  const module = await import(/* webpackIgnore: true */ new URL('ort.wasm.min.mjs', ortUrl).href);
  return module.default?.InferenceSession ? module.default : module;
}

async function sha256Hex(bytes) {
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
}

export async function createEngine({ ortUrl, modelUrl, sha256 }) {
  const ort = await loadOrt(ortUrl);
  ort.env.wasm.wasmPaths = ortUrl;
  ort.env.wasm.numThreads = 1;
  ort.env.wasm.proxy = false;
  const response = await fetch(modelUrl, { credentials: 'omit' });
  if (!response.ok) throw new Error(`Model not available (${response.status})`);
  const bytes = await response.arrayBuffer();
  if (sha256) {
    if (!globalThis.crypto?.subtle) throw new Error('Model checksum needs a secure context (https or localhost)');
    const hash = await sha256Hex(bytes);
    if (hash !== sha256) throw new Error('Model checksum mismatch');
  }
  const session = await ort.InferenceSession.create(new Uint8Array(bytes), {
    executionProviders: ['wasm'],
    graphOptimizationLevel: 'all',
  });

  return {
    /** input: { pixels, width, height, slope, intercept, fov, span } -> Float32Array(64) */
    async run(input) {
      const image = new ort.Tensor('float32', toModelInput(input), [1, 3, 96, 96]);
      const meta = new ort.Tensor('float32', Float32Array.of(input.fov / 500, input.span / 500), [1, 2]);
      const output = await session.run({ image, meta });
      const result = Float32Array.from(output.predictions.data);
      image.dispose?.();
      meta.dispose?.();
      output.predictions.dispose?.();
      return result;
    },
    release() {
      session.release?.();
    },
  };
}
