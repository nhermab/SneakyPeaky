/*
 * Copyright (c) 2026 Nick Hermans UZ Leuven
 * SPDX-License-Identifier: MIT
 */
import React, { useEffect, useState } from 'react';
import { store } from '../ohif/runtime';

const STATUS_TEXT = {
  pending: 'Analysing this series…',
  unavailable: 'No anatomy navigation for this series.',
  error: 'Anatomy navigation is not available.',
};

function useActiveViewportId(viewportGridService) {
  const [id, setId] = useState(() => viewportGridService.getActiveViewportId());
  useEffect(() => {
    const { unsubscribe } = viewportGridService.subscribe(
      viewportGridService.EVENTS.ACTIVE_VIEWPORT_ID_CHANGED,
      ({ viewportId }) => setId(viewportId)
    );
    return unsubscribe;
  }, [viewportGridService]);
  return id;
}

function useStore() {
  const [, setTick] = useState(0);
  useEffect(() => store.subscribe(() => setTick(t => t + 1)), []);
  return store;
}

/**
 * Optional side panel: the chapters and landmarks of the active viewport as a
 * list to jump through, the rail toggle, and what the estimates mean.
 */
export default function AnatomyPanel({ servicesManager, commandsManager }) {
  const { viewportGridService } = servicesManager.services;
  const viewportId = useActiveViewportId(viewportGridService);
  useStore();
  const entry = store.get(viewportId);
  const jump = target => commandsManager.runCommand('jumpToAnatomy', { ...target, viewportId });

  const current = entry?.status === 'ready'
    ? entry.regions.find(r => entry.index >= r.start && entry.index <= r.end)
    : null;
  const landmarks = entry?.status === 'ready'
    ? [...entry.bands].sort((a, b) => a.center - b.center)
    : [];

  return (
    <div className="sp-panel">
      <label className="sp-panel__toggle">
        <input
          type="checkbox"
          checked={store.enabled}
          onChange={() => commandsManager.runCommand('toggleAnatomyRail')}
        />
        Show anatomy rail beside the scrollbar
      </label>

      {!entry && <p className="sp-panel__note">Select a viewport with a CT series.</p>}
      {entry && entry.status !== 'ready' && (
        <p className="sp-panel__note">
          {STATUS_TEXT[entry.status] || ''}
          {entry.reason ? <><br /><span className="sp-panel__muted">{entry.reason}</span></> : null}
        </p>
      )}

      {entry?.status === 'ready' && (
        <>
          <h3 className="sp-panel__heading">Regions</h3>
          <ul className="sp-panel__list">
            {entry.regions.map(region => (
              <li key={`${region.label}-${region.start}`}>
                <button
                  type="button"
                  className={`sp-panel__item${region === current ? ' is-current' : ''}`}
                  style={{ '--sp-color': region.color } as React.CSSProperties}
                  onClick={() => jump({ label: region.label })}
                >
                  <span className="sp-panel__dot" />
                  <span className="sp-panel__name">{region.label}</span>
                  <span className="sp-panel__muted">
                    {region.start + 1}–{region.end + 1}
                  </span>
                </button>
              </li>
            ))}
          </ul>

          <h3 className="sp-panel__heading">Landmarks</h3>
          <ul className="sp-panel__list">
            {landmarks.map(band => (
              <li key={band.key}>
                <button
                  type="button"
                  className="sp-panel__item"
                  style={{ '--sp-color': band.color } as React.CSSProperties}
                  onClick={() => jump({ key: band.key })}
                  title={band.inferred ? 'Inferred from other landmarks' : 'Estimated by the model'}
                >
                  <span className={`sp-panel__dot${band.inferred ? ' is-inferred' : ''}`} />
                  <span className="sp-panel__name">{band.label}</span>
                  <span className="sp-panel__muted">
                    {band.inferred ? 'inferred' : 'estimated'} · {band.center + 1}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </>
      )}

      <p className="sp-panel__disclaimer">
        Approximate navigation aid computed in this browser from three images of the series. Not a
        segmentation and not for diagnosis. A missing region says nothing about whether an organ is
        present.
      </p>
    </div>
  );
}
