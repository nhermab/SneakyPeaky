/*
 * Copyright (c) 2026 Nick Hermans UZ Leuven
 * SPDX-License-Identifier: MIT
 */
import { createEngine } from './engine.js';

let engine = null;

self.onmessage = async ({ data }) => {
  const { id, config, input } = data;
  try {
    if (!engine) engine = createEngine(config);
    const result = await (await engine).run(input);
    self.postMessage({ id, result }, [result.buffer]);
  } catch (error) {
    engine = null;
    self.postMessage({ id, error: String(error?.message || error) });
  }
};
