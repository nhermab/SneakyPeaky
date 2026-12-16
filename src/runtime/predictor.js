/*
 * Copyright (c) 2026 Nick Hermans UZ Leuven
 * SPDX-License-Identifier: MIT
 */
import { createEngine } from './engine.js';
import { MODEL } from './model.js';

/**
 * One shared predictor for all viewports. Requests are serialized (the model
 * is small; three slices per series are enough), run in a dedicated worker,
 * and the worker is terminated after a minute without work. If the browser or
 * bundler cannot start the worker, inference falls back to the main thread.
 */

const IDLE_MS = 60_000;
const TIMEOUT_MS = 30_000;

function defaultOrtUrl() {
  const base = (typeof window !== 'undefined' && window.PUBLIC_URL) || '/';
  return new URL(`${base.replace(/\/?$/, '/')}ort/`, window.location.href).href;
}

export function createPredictor(options = {}) {
  const config = {
    ortUrl: options.ortUrl ? new URL(options.ortUrl, window.location.href).href : defaultOrtUrl(),
    modelUrl: new URL(options.modelUrl || MODEL.url, window.location.href).href,
    // A custom model is verified only when its checksum is configured.
    sha256: options.modelUrl
      ? options.modelSha256 || null
      : options.verifyModelChecksum === false
        ? null
        : MODEL.sha256,
  };
  let worker = null;
  let fallback = null;
  let useFallback = false;
  let idle = null;
  let sequence = 0;
  let queue = Promise.resolve();
  const pending = new Map();

  function stopWorker() {
    worker?.terminate();
    worker = null;
    for (const { reject } of pending.values()) reject(new Error('Worker stopped'));
    pending.clear();
  }

  function startWorker() {
    const w = new Worker(new URL('./model.worker.js', import.meta.url));
    w.onmessage = ({ data }) => {
      const entry = pending.get(data.id);
      if (!entry) return;
      pending.delete(data.id);
      if (data.error) entry.reject(new Error(data.error));
      else entry.resolve(data.result);
    };
    w.onerror = event => {
      event.preventDefault?.();
      const error = new Error(event.message || 'Worker failed');
      for (const { reject } of pending.values()) reject(error);
      pending.clear();
      useFallback = true;
      stopWorker();
    };
    return w;
  }

  async function runInWorker(input) {
    worker ||= startWorker();
    const id = ++sequence;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        pending.delete(id);
        stopWorker();
        reject(new Error('Inference timed out'));
      }, TIMEOUT_MS);
      pending.set(id, {
        resolve: value => { clearTimeout(timer); resolve(value); },
        reject: error => { clearTimeout(timer); reject(error); },
      });
      worker.postMessage({ id, config, input }, [input.pixels.buffer]);
    });
  }

  async function runOnMainThread(input) {
    fallback ||= createEngine(config);
    return (await fallback).run(input);
  }

  async function run(input) {
    clearTimeout(idle);
    try {
      if (!useFallback && typeof Worker !== 'undefined') {
        try {
          return await runInWorker({ ...input, pixels: input.pixels.slice() });
        } catch (error) {
          // A missing model or checksum mismatch fails the same way on the main thread.
          if (/checksum|Model not available/.test(error.message)) throw error;
          useFallback = true;
          stopWorker();
        }
      }
      return await runOnMainThread(input);
    } finally {
      idle = setTimeout(() => {
        stopWorker();
        fallback?.then(engine => engine.release(), () => {});
        fallback = null;
      }, IDLE_MS);
    }
  }

  return {
    /** Serialized across all callers. */
    predict(input) {
      const result = queue.then(() => run(input));
      queue = result.catch(() => {});
      return result;
    },
    dispose() {
      clearTimeout(idle);
      stopWorker();
      fallback?.then(engine => engine.release(), () => {});
      fallback = null;
    },
  };
}
