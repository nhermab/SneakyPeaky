/*
 * Copyright (c) 2026 Nick Hermans UZ Leuven
 * SPDX-License-Identifier: MIT
 */
/**
 * Shared state between the viewport rails and the Anatomy panel:
 * per viewport { status, reason, regions, bands, total, index }.
 * status: 'pending' | 'ready' | 'unavailable' | 'error'
 */
export function createStore() {
  const entries = new Map();
  const listeners = new Set();
  let enabled = true;

  function emit() {
    for (const listener of listeners) listener();
  }

  return {
    get: viewportId => entries.get(viewportId),
    set(viewportId, patch) {
      entries.set(viewportId, { ...(entries.get(viewportId) || {}), ...patch });
      emit();
    },
    delete(viewportId) {
      if (entries.delete(viewportId)) emit();
    },
    clear() {
      entries.clear();
      emit();
    },
    get enabled() {
      return enabled;
    },
    setEnabled(value) {
      enabled = Boolean(value);
      emit();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
