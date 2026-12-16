/**
 * Copyright (c) 2026 Nick Hermans UZ Leuven
 * SPDX-License-Identifier: MIT
 *
 * Second-stage refiner: nudges each reliable landmark by at most 15 mm using
 * what all landmarks saw across the sampled images. A small recurrent cell
 * reads each landmark's observations; the mean state of the reliable
 * landmarks gives the shared context; a two-layer head outputs the shift.
 * Weights: models/sneakypeaky-refiner.json.
 */

const MAX_SHIFT_MM = 15;

const sigmoid = x => 1 / (1 + Math.exp(-Math.max(-40, Math.min(40, x))));
const hardSwish = x => (x <= -3 ? 0 : x >= 3 ? x : (x * (x + 3)) / 6);

/** bias + weights . vector, summed left to right. */
function affine(bias, weights, vector) {
  let sum = bias;
  for (let i = 0; i < vector.length; i++) sum += weights[i] * vector[i];
  return sum;
}

export function createRefiner({ weights }) {
  const { embedding, observation, gru, head } = weights;
  const width = embedding[0].length;

  /** One recurrent step: state <- cell(state, input). */
  function step(state, input) {
    const fromInput = gru.inputWeight.map((row, i) => affine(gru.inputBias[i], row, input));
    const fromState = gru.hiddenWeight.map((row, i) => affine(gru.hiddenBias[i], row, state));
    for (let i = 0; i < width; i++) {
      const reset = sigmoid(fromInput[i] + fromState[i]);
      const update = sigmoid(fromInput[width + i] + fromState[width + i]);
      const candidate = Math.tanh(fromInput[2 * width + i] + reset * fromState[2 * width + i]);
      state[i] = (1 - update) * candidate + update * state[i];
    }
  }

  /** Features of one image's answer for one landmark, relative to its estimate. */
  function features(view, k, estimateMm, seen) {
    const p = view.prediction;
    const toUpper = p[4 * k + 1];
    const toLower = p[4 * k + 2];
    const values = [
      (view.zMm - estimateMm) / 100,
      p[4 * k] / 4,
      (view.zMm - (toUpper + toLower) / 2 - estimateMm) / 60,
      (toLower - toUpper) / 2 / 60,
      Math.max(8, p[4 * k + 3]) / 60,
      seen ? 1 : 0,
    ];
    return observation.weight.map((row, i) => Math.tanh(affine(observation.bias[i], row, values)));
  }

  /**
   * estimates: combine() output in model order; observations: [{ zMm, prediction }].
   * Returns new estimates; unreliable ones are returned unchanged.
   */
  return function refine(estimates, observations, geometry) {
    const views = observations.slice(0, 3);
    const reliable = estimates.filter(e => e.reliable);
    if (views.length < 2 || estimates.length !== embedding.length || reliable.length < 2) {
      return estimates;
    }
    const meanMm = reliable.reduce((s, e) => s + e.zMm, 0) / reliable.length;

    const states = estimates.map((e, k) => {
      const state = Float64Array.from(embedding[k]);
      for (const view of views) step(state, features(view, k, e.zMm, e.seen));
      return state;
    });
    const context = new Float64Array(width);
    estimates.forEach((e, k) => {
      if (e.reliable) for (let i = 0; i < width; i++) context[i] += states[k][i];
    });
    for (let i = 0; i < width; i++) context[i] /= reliable.length;

    const pos = geometry.positionsMm;
    return estimates.map((e, k) => {
      if (!e.reliable) return e;
      const input = [...states[k], ...context, (e.zMm - meanMm) / 200];
      let out = head.bias2;
      for (let j = 0; j < head.weight1.length; j++) {
        out += head.weight2[j] * hardSwish(affine(head.bias1[j], head.weight1[j], input));
      }
      const zMm = Math.max(pos[pos.length - 1], Math.min(pos[0], e.zMm + MAX_SHIFT_MM * Math.tanh(out)));
      let ordered = 0;
      for (let o = 1; o < pos.length; o++) {
        if (Math.abs(pos[o] - zMm) < Math.abs(pos[ordered] - zMm)) ordered = o;
      }
      return { ...e, zMm, orderedIndex: ordered, displayIndex: geometry.orderedIndices[ordered] };
    });
  };
}
