/*
 * Copyright (c) 2026 Nick Hermans UZ Leuven
 * SPDX-License-Identifier: MIT
 */
/**
 * Runtime configuration from `window.config.sneakyPeaky`:
 *
 *   enabled              default true; false turns the extension off entirely
 *   showRail             default true; initial visibility of the rail
 *   labelsMinWidth       default 220 px; narrower viewports show the strip only
 *   ortUrl               default `<PUBLIC_URL>ort/` (OHIF copies onnxruntime-web there)
 *   modelUrl             optional replacement model (same inputs and outputs)
 *   modelSha256          checksum for modelUrl; without it a custom model is not verified
 *   verifyModelChecksum  default true for the bundled model
 */
const DEFAULTS = {
  enabled: true,
  showRail: true,
  labelsMinWidth: 220,
};

export function getConfig() {
  const custom = (typeof window !== 'undefined' && window.config?.sneakyPeaky) || {};
  return { ...DEFAULTS, ...custom };
}
