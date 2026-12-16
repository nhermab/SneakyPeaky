/*
 * Copyright (c) 2026 Nick Hermans UZ Leuven
 * SPDX-License-Identifier: MIT
 */
import { cache, Enums, imageLoader, metaData, utilities } from '@cornerstonejs/core';
import { stackGeometry } from '../core/geometry.js';
import { locateLandmarks } from '../core/locate.js';
import { createRefiner } from '../core/refiner.js';
import { landmarkBands, railRegions } from '../core/regions.js';
import refinerModel from '../../models/sneakypeaky-refiner.json';
import { createPredictor } from '../runtime/predictor.js';
import { createRail } from '../ui/rail.js';
import { explainIneligible, readHeader } from './headers.js';

const MAX_CACHED_SERIES = 24;
const refine = createRefiner(refinerModel);

function seriesKey(imageIds) {
  return `${imageIds.length}|${imageIds[0]}|${imageIds[imageIds.length - 1]}`;
}

function idle() {
  return new Promise(resolve =>
    typeof requestIdleCallback === 'function'
      ? requestIdleCallback(() => resolve(), { timeout: 500 })
      : setTimeout(resolve, 50)
  );
}

/** HU pixels of one cached or freshly loaded image, never the viewer's own buffer. */
async function huInput(imageId, geometry) {
  const image =
    cache.getImage(imageId) ||
    (await imageLoader.loadAndCacheImage(imageId, { priority: 5, requestType: 'prefetch' }));
  if (!image || image.color || image.rgba) return null;
  const width = image.columns;
  const height = image.rows;
  const raw = image.getPixelData();
  // OHIF pre-scales CT to HU by default; otherwise apply the modality LUT here.
  const scaled = image.preScale?.scaled;
  const slope = scaled ? 1 : Number(image.slope ?? 1);
  const intercept = scaled ? 0 : Number(image.intercept ?? 0);
  if (!raw || raw.length !== width * height || !Number.isFinite(slope) || !slope || !Number.isFinite(intercept)) {
    return null;
  }
  return {
    pixels: raw.slice(),
    width,
    height,
    slope,
    intercept,
    fov: geometry.fovMm,
    span: geometry.coverageMm,
  };
}

/**
 * Attaches an anatomy rail to every stack viewport that shows a native axial
 * CT series, runs the landmark model on at most three of its images and keeps
 * the rail in step with the displayed image.
 */
export function createController({ servicesManager, store, config = {} }) {
  const { cornerstoneViewportService, viewportGridService, cineService } = servicesManager.services;
  const predictor = createPredictor(config);
  const attached = new Map(); // viewportId -> attachment
  const results = new Map(); // series key -> Promise<result>
  const subscriptions = [];

  function analyse(imageIds) {
    const key = seriesKey(imageIds);
    if (results.has(key)) {
      const hit = results.get(key);
      results.delete(key);
      results.set(key, hit);
      return hit;
    }
    const job = (async () => {
      const headers = imageIds.map(id => readHeader(metaData, id));
      const geometry = stackGeometry(headers);
      if (!geometry) return { status: 'unavailable', reason: explainIneligible(headers) };
      await idle();
      const landmarks = await locateLandmarks(
        geometry,
        async displayIndex => {
          const input = await huInput(imageIds[displayIndex], geometry);
          return input ? predictor.predict(input) : null;
        },
        { refine }
      );
      if (!landmarks.length) {
        return { status: 'unavailable', reason: 'No landmark could be placed reliably' };
      }
      const bands = landmarkBands(landmarks, geometry);
      return { status: 'ready', landmarks, bands, regions: railRegions(bands, geometry) };
    })().catch(error => {
      results.delete(key);
      console.warn('[sneakyPeaky] anatomy navigation unavailable:', error?.message || error);
      return { status: 'error', reason: String(error?.message || error) };
    });
    results.set(key, job);
    while (results.size > MAX_CACHED_SERIES) results.delete(results.keys().next().value);
    return job;
  }

  function seek(viewportId, imageIndex) {
    const viewport = cornerstoneViewportService.getCornerstoneViewport(viewportId);
    if (!viewport?.element) return;
    if (cineService?.getState?.().isCineEnabled) {
      cineService.stopClip(viewport.element, { viewportId });
      cineService.setCine({ id: viewportId, isPlaying: false });
    }
    utilities.jumpToSlice(viewport.element, { imageIndex, debounceLoading: true });
  }

  /** OHIF's corner text to the right of the viewport, as px ranges on the rail track. */
  function obstaclesFor(element, rail) {
    const wrapper = element.closest('.viewport-wrapper') || element.parentElement;
    const track = rail.element.querySelector('.sp-rail__track');
    if (!wrapper || !track) return [];
    const trackRect = track.getBoundingClientRect();
    const reach = trackRect.left - 200;
    const result = [];
    for (const item of wrapper.querySelectorAll('.overlay-item')) {
      const r = item.getBoundingClientRect();
      if (!r.height || r.right < reach) continue;
      result.push({ top: r.top - trackRect.top, bottom: r.bottom - trackRect.top });
    }
    return result;
  }

  function detach(viewportId) {
    const entry = attached.get(viewportId);
    if (!entry) return;
    entry.cancelled = true;
    entry.element.removeEventListener(Enums.Events.STACK_NEW_IMAGE, entry.onImage);
    entry.rail.destroy();
    attached.delete(viewportId);
    store.delete(viewportId);
  }

  function sync(viewportId) {
    const viewport = cornerstoneViewportService.getCornerstoneViewport(viewportId);
    const imageIds = viewport?.type === 'stack' ? viewport.getImageIds?.() || [] : [];
    const current = attached.get(viewportId);
    if (!viewport?.element || imageIds.length < 3) {
      detach(viewportId);
      if (viewport && viewport.type !== 'stack') {
        store.set(viewportId, {
          status: 'unavailable',
          reason: 'Reformatted (MPR) and 3D views have no anatomy rail; use a stack view of the axial series.',
        });
      }
      return;
    }
    const key = seriesKey(imageIds);
    if (current && current.key === key && current.element === viewport.element) return;
    detach(viewportId);

    const element = viewport.element;
    const entry = { key, element, cancelled: false };
    entry.rail = createRail({
      host: element,
      total: imageIds.length,
      labelsMinWidth: config.labelsMinWidth ?? 220,
      onSeek: index => seek(viewportId, index),
      getObstacles: () => obstaclesFor(element, entry.rail),
    });
    entry.rail.setVisible(false);
    entry.onImage = event => {
      const index = event.detail?.imageIdIndex;
      entry.rail.setIndex(index);
      store.set(viewportId, { index });
    };
    element.addEventListener(Enums.Events.STACK_NEW_IMAGE, entry.onImage);
    attached.set(viewportId, entry);
    const index = viewport.getCurrentImageIdIndex?.() ?? 0;
    entry.rail.setIndex(index);
    store.set(viewportId, { status: 'pending', total: imageIds.length, index, regions: [], bands: [] });

    analyse(imageIds).then(result => {
      if (entry.cancelled) return;
      store.set(viewportId, { ...result, total: imageIds.length });
      if (result.status !== 'ready') return;
      entry.rail.setData(result.bands, result.regions);
      entry.rail.setVisible(store.enabled);
    });
  }

  function syncAll() {
    const { viewports } = viewportGridService.getState();
    const ids = new Set(viewports instanceof Map ? viewports.keys() : Object.keys(viewports || {}));
    for (const viewportId of [...attached.keys()]) {
      if (!ids.has(viewportId)) detach(viewportId);
    }
    for (const viewportId of ids) sync(viewportId);
  }

  subscriptions.push(
    cornerstoneViewportService.subscribe(
      cornerstoneViewportService.EVENTS.VIEWPORT_DATA_CHANGED,
      ({ viewportId }) => sync(viewportId)
    ),
    viewportGridService.subscribe(viewportGridService.EVENTS.GRID_STATE_CHANGED, () =>
      setTimeout(syncAll, 0)
    ),
    store.subscribe(() => {
      for (const [viewportId, entry] of attached) {
        entry.rail.setVisible(store.enabled && store.get(viewportId)?.status === 'ready');
      }
    })
  );
  syncAll();

  return {
    seek,
    destroy() {
      for (const s of subscriptions) (s.unsubscribe || s)?.();
      for (const viewportId of [...attached.keys()]) detach(viewportId);
      results.clear();
      predictor.dispose();
    },
  };
}
