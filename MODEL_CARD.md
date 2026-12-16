# Model card: sneakyPeaky landmarks

`models/sneakypeaky-landmarks.onnx` is the model behind the anatomy rail, with
a small companion refiner in `models/sneakypeaky-refiner.json`. Together they
are a navigation aid, not a diagnostic device.

| | |
|---|---|
| Author | Nick Hermans UZ Leuven |
| Licence | MIT (see [LICENSE](./LICENSE)) |
| File | `models/sneakypeaky-landmarks.onnx` (ONNX opset 18, FP32, 850 KB) |
| SHA-256 | `ad6b114f58dde6ca3759f81bf294563fe21f50556296a3b13a1e91668a566cc4` (verified by the runtime before use) |
| Runtime | ONNX Runtime Web, WebAssembly, one thread, in a Web Worker. Under 1 ms per image on a laptop CPU |
| Refiner | `models/sneakypeaky-refiner.json`, evaluated in plain JavaScript by `src/core/refiner.js` |

## What it does

For **one axial CT image**, the model estimates for each of 16 anatomical
landmarks whether it is visible and where it lies along the body axis relative
to that image. The extension runs it on at most three images per series,
combines the answers, lets the refiner adjust them by at most 15 mm, and turns
them into the regions shown on the rail.

### Input

| Name | Shape | Content |
|---|---|---|
| `image` | `[1, 3, 96, 96]` float32, 0..1 | The image in Hounsfield units, windowed three ways before downsampling to 96x96: lung (low -1350, width 1500), soft tissue (low -160, width 400), bone (low -500, width 1800). See `src/core/preprocess.js`. |
| `meta` | `[1, 2]` float32 | `[field of view mm / 500, scan coverage mm / 500]` |

### Output

`predictions`, shape `[1, 16, 4]`: per landmark `[visibility logit, distance to
upper edge mm, distance to lower edge mm, uncertainty mm]`. Distances are
positive toward the feet: `z_edge = z_image - d`.

Landmarks, head to feet: head, neck/thyroid, lung apices, aortic arch,
carina/hila, lungs, heart, diaphragm/liver dome, liver, spleen, stomach,
pancreas, kidneys, aortic bifurcation, bladder, hips/pelvis.

The typical position and extent of each landmark in `src/core/landmarks.js`
(used to infer landmarks the model did not place) are generic adult averages.

## Accuracy

Measured results, training and data are described in [README.md](./README.md)
sections 2 and 3. In short: with at most three images per series, 92% to 96%
of markers land inside the reference range of their landmark, and the mean
distance to the reference centre is 17 to 23 mm. Landmark positions are
approximate; the aortic bifurcation is the least reliable landmark. The
reference labels were produced automatically, not by radiologists, so the
model carries no claim of clinical accuracy.

## Intended use and limits

- **Intended use**: faster scrolling to an approximate body region in a CT stack
  that is already open in a viewer.
- **Not for**: diagnosis, detecting or excluding disease, measuring organs,
  or deciding whether an organ is present. A missing region on the rail says
  nothing about the patient.
- Only native axial CT stacks are analysed; MR, PET, X-ray, multi-frame
  objects, localizers and reformatted views are skipped.
- Unusual anatomy, post-surgical changes, children, extreme fields of view and
  heavy artefacts may give wrong regions.
- Regions inferred from other landmarks (shown hatched and marked "≈") are
  extrapolations from typical anatomy, not model observations.
- The repository contains no images, labels or patient data.
