/*
 * Copyright (c) 2026 Nick Hermans UZ Leuven
 * SPDX-License-Identifier: MIT
 */
/**
 * The bundled landmark model (see MODEL_CARD.md). The bundler emits the file
 * as a static asset; the checksum is verified before the model is used.
 */
export const MODEL = {
  name: 'sneakypeaky-landmarks',
  url: new URL('../../models/sneakypeaky-landmarks.onnx', import.meta.url).href,
  sha256: 'ad6b114f58dde6ca3759f81bf294563fe21f50556296a3b13a1e91668a566cc4',
};
