/*
 * Copyright (c) 2026 Nick Hermans UZ Leuven
 * SPDX-License-Identifier: MIT
 */
/**
 * Maps Cornerstone/OHIF metadata of one image to the plain header the core
 * expects. Prefers OHIF's naturalized `instance` module and falls back to the
 * standard Cornerstone modules.
 */
export function readHeader(metaData, imageId) {
  const instance = metaData.get('instance', imageId) || {};
  const plane = metaData.get('imagePlaneModule', imageId) || {};
  const series = metaData.get('generalSeriesModule', imageId) || {};
  const imageType = [].concat(instance.ImageType || []).join('\\').toUpperCase();
  const pixelSpacing =
    instance.PixelSpacing ||
    (plane.rowPixelSpacing && plane.columnPixelSpacing
      ? [plane.rowPixelSpacing, plane.columnPixelSpacing]
      : plane.pixelSpacing);
  return {
    modality: instance.Modality || series.modality,
    rows: instance.Rows ?? plane.rows,
    columns: instance.Columns ?? plane.columns,
    pixelSpacing,
    imagePositionPatient: instance.ImagePositionPatient || plane.imagePositionPatient,
    imageOrientationPatient: instance.ImageOrientationPatient || plane.imageOrientationPatient,
    frameOfReferenceUid: instance.FrameOfReferenceUID || plane.frameOfReferenceUID,
    numberOfFrames: instance.NumberOfFrames,
    seriesDescription: instance.SeriesDescription || series.seriesDescription || '',
    bodyPartExamined: instance.BodyPartExamined || '',
    seriesInstanceUid: instance.SeriesInstanceUID || series.seriesInstanceUID,
    derived: /LOCALIZER/.test(imageType),
  };
}

/** Why a stack gets no rail, in words for the panel. */
export function explainIneligible(headers) {
  const first = headers[0];
  if (!first) return 'No images';
  if (first.modality !== 'CT') return 'Only CT series are analysed';
  if (headers.length < 3) return 'Too few images';
  if (headers.some(h => Number(h.numberOfFrames) > 1)) return 'Multi-frame images are not supported';
  return 'Not a single axial CT stack with consistent geometry';
}
