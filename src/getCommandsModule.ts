/*
 * Copyright (c) 2026 Nick Hermans UZ Leuven
 * SPDX-License-Identifier: MIT
 */
import { store } from './ohif/runtime';

/**
 * Commands, usable from hotkeys, toolbar buttons or other extensions:
 *
 *   toggleAnatomyRail                 show / hide the rail in every viewport
 *   jumpToAnatomy { key | label }     go to a chapter or landmark (e.g. 'liver', 'Abdomen')
 *   nextAnatomyRegion                 go to the next chapter toward the feet
 *   previousAnatomyRegion             go to the previous chapter toward the head
 *
 * All act on the active viewport unless `viewportId` is given.
 */
export default function getCommandsModule({ servicesManager, getController }) {
  const { viewportGridService } = servicesManager.services;

  function target(viewportId) {
    const id = viewportId || viewportGridService.getActiveViewportId();
    const entry = store.get(id);
    return entry?.status === 'ready' ? { id, entry } : null;
  }

  function step(direction, viewportId) {
    const found = target(viewportId);
    if (!found) return;
    const { id, entry } = found;
    const regions = entry.regions;
    const index = entry.index ?? 0;
    const at = regions.findIndex(r => index >= r.start && index <= r.end);
    let next = at + direction;
    if (at < 0) {
      next = direction > 0 ? regions.findIndex(r => r.start > index) : regions.findLastIndex(r => r.end < index);
    }
    const region = regions[next];
    if (region) getController()?.seek(id, region.center);
  }

  const actions = {
    toggleAnatomyRail: () => store.setEnabled(!store.enabled),
    jumpToAnatomy: ({ key, label, viewportId }) => {
      const found = target(viewportId);
      if (!found) return;
      const { id, entry } = found;
      const same = (a, b) => String(a || '').toLowerCase() === String(b || '').toLowerCase();
      // A label names a region first (e.g. 'Abdomen'); a key names a landmark (e.g. 'liver').
      const hit = label
        ? entry.regions.find(r => same(r.label, label)) || entry.bands.find(b => same(b.label, label))
        : entry.bands.find(b => same(b.key, key)) || entry.regions.find(r => same(r.key, key));
      if (hit) getController()?.seek(id, hit.center);
    },
    nextAnatomyRegion: ({ viewportId } = {}) => step(1, viewportId),
    previousAnatomyRegion: ({ viewportId } = {}) => step(-1, viewportId),
  };

  return {
    actions,
    definitions: {
      toggleAnatomyRail: { commandFn: actions.toggleAnatomyRail },
      jumpToAnatomy: { commandFn: actions.jumpToAnatomy },
      nextAnatomyRegion: { commandFn: actions.nextAnatomyRegion },
      previousAnatomyRegion: { commandFn: actions.previousAnatomyRegion },
    },
    defaultContext: 'VIEWER',
  };
}
