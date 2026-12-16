/**
 * Copyright (c) 2026 Nick Hermans UZ Leuven
 * SPDX-License-Identifier: MIT
 *
 * Body-axis geometry of an axial CT stack.
 *
 * Positions are mm along the slice normal, pointing to the head. "Ordered"
 * indices run head to feet; `orderedIndices[o]` is the display index of the
 * o-th image from the head, `positionsMm[o]` its position.
 */

/** Numbers from a DICOM multi-valued attribute: array, typed array or "a\\b\\c". */
export function numbers(value) {
  if (value == null) return [];
  if (typeof value === 'string') return value.split('\\').map(Number);
  if (typeof value === 'number') return [value];
  return Array.from(value, Number);
}

const LOCALIZER = /scout|localiz|localis|topogram|surview|scanogram|survey/i;
const MIN_COVERAGE_MM = 35;

function headNormal(orientation) {
  const [rx, ry, rz, cx, cy, cz] = orientation;
  let n = [ry * cz - rz * cy, rz * cx - rx * cz, rx * cy - ry * cx];
  const length = Math.hypot(...n) || 1;
  n = n.map(v => v / length);
  return n[2] < 0 ? n.map(v => -v) : n;
}

/**
 * Geometry for plain image headers:
 * { modality, rows, columns, pixelSpacing, imagePositionPatient,
 *   imageOrientationPatient, frameOfReferenceUid, numberOfFrames,
 *   seriesDescription, bodyPartExamined, derived }
 * or null when the stack is not one native axial CT sweep in display order.
 */
export function stackGeometry(headers) {
  const first = headers[0];
  if (headers.length < 3 || first?.modality !== 'CT' || LOCALIZER.test(first.seriesDescription || '')) {
    return null;
  }
  const reference = numbers(first.imageOrientationPatient);
  const positions = [];
  for (const h of headers) {
    const orientation = numbers(h?.imageOrientationPatient);
    const position = numbers(h?.imagePositionPatient);
    const spacing = numbers(h?.pixelSpacing);
    const valid =
      h?.modality === 'CT' &&
      !h.derived &&
      !(Number(h.numberOfFrames) > 1) &&
      h.frameOfReferenceUid === first.frameOfReferenceUid &&
      orientation.length === 6 &&
      position.length === 3 &&
      spacing.length === 2 &&
      [...orientation, ...position, ...spacing].every(Number.isFinite) &&
      spacing.every(v => v > 0) &&
      // Axial: the row and column directions span the patient's x/y plane.
      Math.abs(orientation[0] * orientation[4] - orientation[1] * orientation[3]) >= 0.95 &&
      Number(h.rows) >= 96 &&
      Number(h.columns) >= 96 &&
      Number(h.rows) === Number(first.rows) &&
      Number(h.columns) === Number(first.columns) &&
      orientation.every((v, i) => Math.abs(v - reference[i]) <= 0.01);
    if (!valid) return null;
    positions.push(position);
  }

  const normal = headNormal(reference);
  const along = positions.map(([x, y, z]) => x * normal[0] + y * normal[1] + z * normal[2]);
  const orderedIndices = along.map((_, i) => i).sort((a, b) => along[b] - along[a]);
  const positionsMm = Float64Array.from(orderedIndices, i => along[i]);
  const last = positionsMm.length - 1;
  const coverageMm = Math.abs(positionsMm[0] - positionsMm[last]);
  if (coverageMm < MIN_COVERAGE_MM) return null;

  // The display order must be the body axis, in either direction, without
  // repeated positions (a repeated phase has no single seek axis).
  const headFirst = orderedIndices[0] === 0;
  for (let o = 0; o <= last; o++) {
    if (orderedIndices[o] !== (headFirst ? o : last - o)) return null;
    if (o && positionsMm[o - 1] - positionsMm[o] < 0.01) return null;
  }

  return {
    orderedIndices,
    positionsMm,
    coverageMm,
    fovMm: Number(first.rows) * numbers(first.pixelSpacing)[0],
    description: `${first.seriesDescription || ''} ${first.bodyPartExamined || ''}`,
  };
}
