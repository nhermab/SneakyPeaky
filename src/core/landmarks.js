/**
 * Copyright (c) 2026 Nick Hermans UZ Leuven
 * SPDX-License-Identifier: MIT
 *
 * The 16 landmarks the model reports, head to feet, in model output order.
 * `typical` is [centre, extent] in mm below the vertex for an average adult:
 * used only to infer landmarks the model did not place.
 */
export const LANDMARKS = [
  { key: 'brain_head', label: 'Head', color: '#c7b6ff', typical: [0, 57] },
  { key: 'neck_thyroid', label: 'Neck / thyroid', color: '#9eddd3', typical: [192, 48] },
  { key: 'lung_apices', label: 'Lung apices', color: '#83d6ff', typical: [240, 46] },
  { key: 'aortic_arch', label: 'Aortic arch', color: '#ff9e87', typical: [261, 35] },
  { key: 'carina_hila', label: 'Carina / hila', color: '#fbc486', typical: [281, 73] },
  { key: 'lungs', label: 'Lungs', color: '#55c0ee', typical: [283, 90] },
  { key: 'heart', label: 'Heart', color: '#ff7383', typical: [303, 60] },
  { key: 'diaphragm_dome', label: 'Diaphragm / liver dome', color: '#ffe09b', typical: [403, 32] },
  { key: 'liver', label: 'Liver', color: '#eca458', typical: [461, 64] },
  { key: 'spleen', label: 'Spleen', color: '#c093eb', typical: [465, 57] },
  { key: 'stomach', label: 'Stomach', color: '#90d690', typical: [483, 89] },
  { key: 'pancreas', label: 'Pancreas', color: '#f3cd65', typical: [486, 43] },
  { key: 'kidneys', label: 'Kidneys', color: '#50d0b9', typical: [500, 61] },
  { key: 'aortic_bifurcation', label: 'Aortic bifurcation', color: '#e98e98', typical: [547, 34] },
  { key: 'bladder', label: 'Bladder', color: '#89aaff', typical: [693, 71] },
  { key: 'hips_pelvis', label: 'Hips / pelvis', color: '#d7bac0', typical: [703, 95] },
];

/** Below the pelvis: inferred from coverage only, the model has no leg output. */
export const LEGS = { key: 'legs', label: 'Legs', color: '#6ddd94' };

/** Body regions shown on the rail, head to feet, and the landmarks in each. */
export const REGIONS = [
  { label: 'Head', keys: ['brain_head'] },
  { label: 'Neck', keys: ['neck_thyroid'] },
  { label: 'Chest', keys: ['lungs', 'heart', 'diaphragm_dome', 'lung_apices', 'aortic_arch', 'carina_hila'] },
  { label: 'Abdomen', keys: ['liver', 'kidneys', 'aortic_bifurcation', 'spleen', 'stomach', 'pancreas'] },
  { label: 'Pelvis', keys: ['bladder', 'hips_pelvis'] },
  { label: 'Legs', keys: ['legs'] },
];

/** Shorter names for landmark-level labels on short scans. */
export const SHORT_LABELS = {
  neck_thyroid: 'Neck',
  carina_hila: 'Carina',
  diaphragm_dome: 'Diaphragm',
  aortic_bifurcation: 'Aortic bifurcation',
  hips_pelvis: 'Pelvis',
};
