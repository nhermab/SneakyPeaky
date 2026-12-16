# sneakyPeaky: locating body regions in a CT series from one to three images, in the browser

**Nick Hermans UZ Leuven** · MIT licence · OHIF Viewer v3 extension (`@ohif/extension-sneaky-peaky`)

> **Not for diagnosis.** sneakyPeaky is a navigation aid. A missing region says
> nothing about whether an organ is present. See [MODEL_CARD.md](./MODEL_CARD.md).

![The sneakyPeaky anatomy rail beside the slice scrollbar in the OHIF viewer: hovering shows the image number and its estimated region](./docs/screenshot.png)

*The anatomy rail in the OHIF viewer. Hovering over the rail shows the image
number and its region; "estimated" marks a region inferred from other landmarks.*

## Abstract

A radiologist who opens a CT series often wants to go straight to one part of
the body, for example the kidneys, without scrolling through hundreds of images
first. We describe sneakyPeaky, a small model and viewer extension that
estimates where 16 anatomical landmarks lie along the body from at most three
images of an axial CT series, and shows the result as a labelled rail beside the
slice scrollbar of the OHIF viewer. The image model is a convolutional neural
network with 190,966 parameters. It was trained with ordinary gradient descent
by distillation from a larger network, then improved by averaging the weights
of three training runs and by small edits of its output weights. A recurrent
network with 1,073 parameters combines the answers from the sampled images.
Everything runs on the user's computer in the browser; no image leaves it. On
held-out patients, with at most three images per series, the region marker
landed inside the expected interval for 96.3% (first cohort) and 92.0% (second
cohort) of the landmarks it marked. In a full-series replay of 35 held-out
series it marked 86% of the landmarks present, with a mean distance of 22 to 23
mm between the chosen image and the reference centre. The reference labels were
produced automatically and were not checked by radiologists, so these figures
measure agreement with those labels, not clinical accuracy.

## 1. Why this problem matters

**The scrollbar tells you where you are, not what you are looking at.** A
modern CT series has several hundred to more than a thousand axial images. The
viewer shows one image at a time and a scrollbar along the side. To reach the
pancreas, the reader scrolls and watches the images go by. That takes seconds
for every jump and it repeats for every series, every prior study and every
viewport. Labelling the scrollbar with body regions (Head, Neck, Chest,
Abdomen, Pelvis, Legs, or individual organs on short scans) turns that search
into a single click.

**Looking at every image is too slow for this purpose.** Running a model on
each image sounds simple, but the model is not the expensive part:

| Step for a 1,000-image series (512 x 512 pixels, 16 bits) | Every image | sneakyPeaky (1 to 3 images) |
|---|---:|---:|
| Pixel data to download and decode | about 500 MiB | about 0.5 to 1.5 MiB |
| Model runs, median 0.40 ms each on one CPU core (native ONNX Runtime) | about 0.4 s | about 1 ms |
| Ready when | after the whole series has arrived | after the first images have arrived |

A viewer loads images over the network in the background while the user is
already reading. Waiting for the whole series before showing the rail would
make it arrive after the user has already scrolled there by hand. The rail is
useful only if it appears within a moment of opening the series, so it must
work from the few images that are available first. Three images also keep the
work small enough to run in a background thread inside the browser without
slowing down the viewer itself.

**Why the browser.** Running locally means no image data is sent to a server,
no server has to be installed, approved or maintained, and the extension works
the same way with any image archive the viewer can open.

**Why one to three images can be enough.** The human body has a fixed order
along its length. One axial image of the upper abdomen already tells you,
roughly, how far away the lungs and the bladder are. The model is trained to
estimate, from one image, the distance from that image to the upper and lower
edge of each of the 16 landmarks, not only whether the landmark is visible on
that image. Further images refine those distances. Measurements on an earlier
version of the model show where the returns stop:

| Images per series (earlier 94k-parameter model, 19 held-out patients) | Landmarks marked / present | Marker inside reference interval | Markers without a reference |
|---|---:|---:|---:|
| 1 | 127 / 186 | 122 / 127 | 7 |
| 2 | 154 / 186 | 149 / 154 | 14 |
| 3 | 167 / 186 | 160 / 167 | 13 |
| 5 | 170 / 186 | 162 / 170 | 17 |

Going from three to five images added two correct markers and four markers
without a reference. sneakyPeaky therefore stops at three.

## 2. Method

### 2.1 Task

For one axial CT image the network outputs, for each of 16 landmarks (head,
neck/thyroid, lung apices, aortic arch, carina/hila, lungs, heart,
diaphragm/liver dome, liver, spleen, stomach, pancreas, kidneys, aortic
bifurcation, bladder, hips/pelvis):

| Output | Meaning |
|---|---|
| Visibility score | Is the landmark visible on this image |
| Distance to upper edge | mm from this image to the landmark's top, positive toward the feet |
| Distance to lower edge | mm from this image to the landmark's bottom |
| Uncertainty | Expected error of the distances, in mm |

Input: the image in Hounsfield units, shown through three fixed windows (lung,
soft tissue, bone) and reduced to 96 x 96 pixels, plus two numbers: the field of
view and the length of the scan, in mm. The image position along the body comes
from the DICOM header, so every distance becomes an absolute position.

### 2.2 Data and labels

Training and evaluation used public axial CT series. Two cohorts were used, split by patient into training and
validation:

| Cohort | Training | Validation |
|---|---|---|
| A | 9,203 labelled images, 719 patients | 1,132 labelled images, 83 patients |
| B | 3,232 labelled images, plus 6,389 unlabelled images from 213 series | held-out patients; 289 landmark-series pairs; 35 complete series (4,576 images) for the full-series replay |

A sample of images per series was labelled (typically 8 to 16). Each label says which of the 16
landmarks are visible on that image. The labels were produced automatically by
a vision-language model and were not reviewed by radiologists. Landmark top
and bottom positions per series were derived from the highest and lowest
labelled image on which the landmark was visible. The unlabelled training
images were checked by hash against all validation images.

### 2.3 Network

| Part | Details | Parameters |
|---|---|---:|
| Image encoder | Convolutional network: depthwise-separable blocks with channel attention, five stages down to a 3 x 3 grid, plus two coordinate channels | most of the 190,966 |
| Landmark head | One shared "body axis" (patient scale and position) plus a learned anchor and correction per landmark, so all 16 estimates stay in anatomical order | included |
| Spatial refinement | One small attention layer that lets the landmark estimates look at the spatial feature map | included |
| Refiner (separate) | Recurrent network (GRU cell, 8 units) that reads each landmark's answers from the sampled images in order, plus a small fully connected layer that shares context between landmarks; moves each estimate by at most 15 mm | 1,073 |

The image network runs in ONNX Runtime Web (WebAssembly, one thread, in a Web
Worker). The refiner is 1,073 numbers in a JSON file, evaluated in plain
JavaScript.

### 2.4 Iterations

The model was developed in rounds. Each round was kept only if it did not lose
correct markers on the validation data.

| Round | What changed | Parameters | Outcome |
|---|---|---:|---|
| 1 | Plain CNN predicting each landmark independently, 960 labelled images | small | No constraint on anatomical order |
| 2 | Shared body-axis head; wider encoder | 94,378 | Order enforced by construction |
| 3 | More labels (5,299, then 8,555, then 11,201 images); training alternated with direct edits of the output layer | 94,378 | Main version for the first viewer |
| 4 | Adaptive choice of up to three images; rules for where to land inside the estimated range | no new weights | Three images chosen as the limit (table in section 1) |
| 5 | Targeted output-weight edits for visibility (92 weights and 15 biases; later 32 weights and 1 bias for the pancreas; one single weight for the spleen) using cohort B | 94,378 | Small gains; the single-weight edit did not hold on later data and was not kept |
| 6 | Three large networks (9.4 million parameters each) trained as teachers; a 190,966-parameter student trained to copy them; three student runs averaged; output biases edited; recurrent refiner added | 190,966 + 1,073 | Shipped as sneakyPeaky |

### 2.5 Training (round 6)

- **Teachers.** Three networks of 9.4 million parameters, three random seeds,
  28 epochs each, trained on the labelled images of both cohorts. Their
  averaged predictions on all training images, including the 6,389 unlabelled
  ones, served as extra targets for the student.
- **Student.** Trained with AdamW and a one-cycle learning-rate schedule,
  gradient clipping and image augmentation. The loss combined three parts: the
  labels, where available; agreement with the teachers; and consistency
  between pairs of images from the same series, which must point to the same
  absolute position for each landmark. The last part also works on unlabelled
  images.
- **Weight averaging.** Three student runs with different seeds started from
  one shared warm-up and were averaged weight by weight into a single network
  (sometimes called a "model soup"). The weights of the last epochs of each run
  were also averaged.

### 2.6 Editing weights directly

Besides gradient training, the project tested whether small, explicit changes
to the trained output weights can fix errors that more training does not fix.
Most edits were designed with the help of an AI coding assistant. They were
computed with ordinary least-squares fits on the network's internal features of
the training images, or with a simple search over one value, without
backpropagation. In rounds 3 and 5 an edit was kept only if it passed fixed
checks on validation data: no correct marker lost and no extra marker without a
reference. In round 6 the check used training images only.

- **Earlier rounds (3 and 5).** Ridge-regression corrections to the visibility,
  position and uncertainty rows of the output layer. In round 3 only 6,144
  weights and 48 biases changed, and the validation score moved from 0.7569 to
  0.7576. In round 5 a pancreas edit of 32 weights raised pancreas F1 on
  cohort B validation from 61.9% to 65.1% (one more image classified
  correctly).
- **Round 6.** For each landmark, one offset to the visibility bias, chosen on
  training images only from a grid between -0.8 and +0.8 and reverted if it
  lowered the training F1. Eleven of 16 biases changed.

Finding: direct edits are cheap, easy to inspect and reversible, but their
measured effect was small, often a handful of images. The large improvements
came from more data and from distillation into a larger student (section 3).

### 2.7 From estimates to the rail

1. The first image is chosen from the series description (for example the
   middle of the chest for a chest CT), otherwise the middle of the series.
2. Each next image is chosen where the landmarks are still most uncertain, at
   least 35 mm from the earlier ones. The process stops after three images or
   earlier when the estimates are settled.
3. Estimates from the images are combined by inverse-variance weighting. A
   landmark that is visible on a sampled image is pinned to that image. The
   recurrent refiner then adjusts each estimate by at most 15 mm.
4. Landmarks the model did not place are filled in from typical adult anatomy,
   scaled to the patient using the landmarks that were placed. These appear
   hatched and marked with `≈` on the rail.
5. The landmarks are grouped into regions with contiguous image ranges and
   drawn beside the scrollbar.

## 3. Results

All results use at most three images per series and held-out validation
patients. Definitions:

- **Marked**: the model placed a marker for a landmark that the reference says
  is in the series.
- **Inside interval**: the image the marker jumps to lies inside the reference
  range of that landmark, with 5 mm tolerance.
- **Exact**: the image the marker jumps to was itself labelled as showing the
  landmark (only possible on labelled images).
- **Without reference**: a marker for a landmark that has no reference label in
  that series. Some of these are correct (the sparse labels miss things), some
  are wrong.
- **Distance**: mean distance in mm between the image the marker jumps to and
  the reference centre of the landmark.

### 3.1 Single image classification (validation)

| Model | Parameters | Cohort | Visibility F1 (all landmarks pooled) | Mean F1 per landmark | Aortic bifurcation F1 | Centre error, one image (mm) |
|---|---:|---|---:|---:|---:|---:|
| Teachers (3, averaged) | 3 x 9,446,294 | A | 0.903 | 0.853 | 0.378 | 25.2 |
| sneakyPeaky | 190,966 | A | 0.897 | 0.844 | 0.417 | 27.2 |
| Teachers (3, averaged) | 3 x 9,446,294 | B | 0.871 | 0.823 | 0.400 | 37.9 |
| sneakyPeaky | 190,966 | B | 0.867 | 0.823 | 0.444 | 40.5 |

The student is about 150 times smaller than the three teachers together and loses
less than one point of F1.

### 3.2 Effect of weight averaging and bias editing (cohort B validation)

| Version | Errors (images x landmarks) | Visibility F1 | Mean F1 per landmark | Aortic bifurcation F1 |
|---|---:|---:|---:|---:|
| Single runs (3 seeds) | 312 / 309 / 307 | | 0.817 / 0.823 / 0.829 | |
| Averaged weights | 308 | 0.870 | 0.823 | 0.370 |
| Averaged weights + bias edit (shipped) | 314 | 0.867 | 0.823 | 0.444 |

The bias edit traded six extra errors overall for better detection of the
aortic bifurcation, the weakest landmark. Navigation results were unchanged or
slightly better (225 instead of 223 exact markers).

### 3.3 Navigation with sampled images (validation)

| Cohort | Landmarks present | Marked | Inside interval | Exact | Without reference | Distance (mm) |
|---|---:|---:|---:|---:|---:|---:|
| A | 961 | 836 (87.0%) | 805 (96.3%) | 772 (92.3%) | 66 | 16.7 |
| A, with refiner | 961 | 836 (87.0%) | 807 (96.5%) | 775 (92.7%) | 66 | 17.1 |
| B | 289 | 250 (86.5%) | 230 (92.0%) | 225 (90.0%) | 12 | 22.2 |

### 3.4 Full-series replay (cohort B, 35 series, 4,576 images)

Here every image position of each series was available to the sampler, as in
the viewer, and the model chose which images to look at (2.8 on average).

| Model | Marked / present | Inside interval | Without reference | Distance (mm) |
|---|---:|---:|---:|---:|
| Earlier model (round 3, 94,378 parameters) | 197 / 289 (68.2%) | 185 (93.9%) | 7 | 23.1 |
| sneakyPeaky without refiner | 249 / 289 (86.2%) | 227 (91.2%) | 16 | 23.0 |
| sneakyPeaky with refiner | 249 / 289 (86.2%) | 231 (92.8%) | 16 | 22.2 |

Compared with the earlier model, sneakyPeaky marks 52 more landmarks inside
their interval and loses 10, at the cost of 9 more markers without a
reference. The refiner moves markers closer by 0.9 mm on average in this
replay; on cohort A it added three exact markers but increased the mean
distance by 0.4 mm.

### 3.5 Speed and size

| | Earlier model | sneakyPeaky |
|---|---:|---:|
| Parameters | 94,378 | 190,966 (+ 1,073 refiner) |
| Model file | 0.4 MB | 0.85 MB |
| One image, native ONNX Runtime, 1 CPU thread, median / 95th percentile | 0.14 / 0.26 ms | 0.40 / 0.68 ms |

Browser timings depend on the machine and were not measured systematically.
In testing the rail appeared shortly after the series opened.

## 4. Limitations

- The reference labels come from an automatic labeller on a sample of images
  per series. They are not expert annotations, and agreement with them is not
  clinical accuracy.
- Positions are approximate. A typical marker lands about 2 cm from the
  reference centre; for some landmarks and patients the error is larger. The
  aortic bifurcation remains the least reliable landmark.
- Some validation data influenced design decisions across rounds. No result
  here comes from a sealed external test set.
- Children, unusual anatomy, post-surgical changes, extreme fields of view and
  heavy artefacts were rare in the data and may give wrong regions.
- Only native axial CT is analysed. MR, PET, X-ray, scouts, multi-frame objects
  and reformatted or 3D views get no rail.

## 5. In the viewer

OHIF's slice scrollbar runs vertically along the right edge of each viewport,
first image at the top. The rail is a thin strip directly to its left, aligned
image for image with the scrollbar:

```text
                                     rail  scrollbar
                         ≈ Head ●     ▓     │
                                      ▓     │
                           Neck ●   ─ ▒     │
                                      ▒     │
                          Chest ●   ─ ░     █  < current image
                                      ░     │
                        Abdomen ●   ─ ▓     │
                         Pelvis ●   ─ ▒     │
                         ≈ Legs ●     ┊     │
```

- **Regions.** Coloured segments for Head, Neck, Chest, Abdomen, Pelvis and
  Legs. A short scan, such as an abdomen-only CT, shows landmark names instead
  (Liver, Kidneys, Aortic bifurcation).
- **Pips.** Short ticks mark region boundaries. Hovering the rail shows dots at
  the estimated level of each landmark.
- **Labels.** Horizontal text left of the rail, centred on its region. Labels
  are thinned so they never overlap each other or OHIF's corner text. The
  region of the current image is always labelled and shown in white.
  Viewports narrower than 220 px show the strip without labels.
- **Estimated or inferred.** Solid segments come from the model. Hatched
  segments and labels marked `≈` are inferred from typical anatomy.
- **Hover card.** Shows the image number and the structures estimated there.
- **Click, drag, wheel.** Click or drag on the rail to go to that image. Click a
  label to go to its landmark. The mouse wheel over the rail still pages
  through images.
- **When it appears.** Only for stack viewports showing a native axial CT
  series with at least 3 images and 35 mm coverage, in body-axis order.
  Results are cached per series, so changing the layout does not run the model
  again.

An optional **Anatomy panel** lists the regions and landmarks of the active
viewport with their image numbers, and has a switch for the rail.

---

## 6. Install and use

Prerequisites: Node.js 24 (OHIF 3.13 declares `>=24`; 22 also worked in testing,
with engine warnings), pnpm 12 (`npx pnpm@12` works), Git.

```bash
# 1. OHIF Viewer at the latest release
git clone https://github.com/OHIF/Viewers.git ohif-viewer
cd ohif-viewer
git fetch --tags
git checkout $(git describe --tags $(git rev-list --tags --max-count=1))

# 2. This extension inside the monorepo's extensions/ folder
git clone https://github.com/nhermab/sneakyPeaky.git extensions/sneaky-peaky

# 3. Register it in the app's plugin list
node -e '
  const fs = require("fs");
  const file = "platform/app/pluginConfig.json";
  const c = JSON.parse(fs.readFileSync(file, "utf8"));
  if (!c.extensions.some(e => e.packageName === "@ohif/extension-sneaky-peaky")) {
    c.extensions.push({ packageName: "@ohif/extension-sneaky-peaky", version: "3.13.19" });
    fs.writeFileSync(file, JSON.stringify(c, null, 2) + "\n");
  }
'

# 4. Install (links the new workspace package) and start
pnpm install --no-frozen-lockfile
pnpm dev
```

Open <http://localhost:3000>, open any axial CT series, and the rail appears beside the
scrollbar. No mode needs to change: the extension attaches to every
Cornerstone stack viewport in every mode.

### Optional: the Anatomy panel and hotkeys

OHIF 3.13 lets a configuration add panels and hotkeys to any mode. In your
app config (for example `platform/app/public/config/default.js`), use the
phase-tagged form of `customizationService`:

```javascript
window.config = {
  // ...
  customizationService: {
    // keep whatever your config already loads globally, for example the theme:
    global: ['@ohif/extension-default.customizationModule.theme'],
    mode: {
      '*': {
        rightPanels: { $push: ['@ohif/extension-sneaky-peaky.panelModule.anatomy'] },
        'ohif.hotkeyBindings': {
          $push: [
            { commandName: 'nextAnatomyRegion', label: 'Next anatomy region', keys: ['shift+pagedown'] },
            { commandName: 'previousAnatomyRegion', label: 'Previous anatomy region', keys: ['shift+pageup'] },
          ],
        },
      },
    },
  },
};
```

### Runtime configuration

```javascript
window.config = {
  // ...
  sneakyPeaky: {
    enabled: true,        // false turns the extension off
    showRail: true,       // initial visibility (toggle with the command or the panel)
    labelsMinWidth: 220,  // px; narrower viewports show the strip only
    // ortUrl: '/ort/',   // where onnxruntime-web/dist is served; OHIF serves it at <PUBLIC_URL>ort/
    // modelUrl, modelSha256: a replacement model with the same inputs and outputs
  },
};
```

### Commands

| Command | Arguments | Effect |
|---|---|---|
| `toggleAnatomyRail` | | Show or hide the rail in every viewport |
| `jumpToAnatomy` | `{ key }` or `{ label }`, optional `viewportId` | Go to a landmark (`key: 'liver'`) or region (`label: 'Abdomen'`) |
| `nextAnatomyRegion` | optional `viewportId` | Go to the next region toward the feet |
| `previousAnatomyRegion` | optional `viewportId` | Go to the previous region toward the head |

A toolbar button with id `SneakyPeaky` (toggles the rail) is registered and
can be added to a mode's toolbar sections.

---

## 7. Code

| Step | Files |
|---|---|
| Is the series eligible, body-axis positions | `src/core/geometry.js` |
| Image preprocessing (three windows, 96 x 96) | `src/core/preprocess.js` |
| Choosing images, combining estimates | `src/core/sampling.js`, `src/core/locate.js` |
| Recurrent refiner | `src/core/refiner.js`, `models/sneakypeaky-refiner.json` |
| Landmarks, typical anatomy, regions | `src/core/landmarks.js`, `src/core/regions.js` |
| Model loading, checksum, Web Worker | `src/runtime/` |
| Rail layout and drawing | `src/ui/layout.js`, `src/ui/rail.js`, `src/ui/rail.css` |
| OHIF integration (viewports, seeking, panel, commands) | `src/ohif/`, `src/index.tsx`, `src/panels/` |

```text
sneakyPeaky/
├── src/
│   ├── index.tsx              # extension lifecycle: starts/stops the controller
│   ├── getCommandsModule.ts   # toggle, jump, next/previous region
│   ├── getPanelModule.tsx     # optional Anatomy panel
│   ├── config.js              # window.config.sneakyPeaky
│   ├── core/                  # framework-free: geometry, sampling, fusion, regions
│   ├── runtime/               # model asset + checksum, worker, ONNX Runtime loader
│   ├── ohif/                  # metadata adapter, viewport controller, shared store
│   ├── ui/                    # rail layout (pure), rail DOM, styles
│   └── panels/AnatomyPanel.tsx
├── models/                    # sneakypeaky-landmarks.onnx + sneakypeaky-refiner.json
├── test/                      # node:test unit tests + synthetic phantom
├── MODEL_CARD.md
└── LICENSE
```

---

## 8. Privacy and safety

- Everything runs in the browser. The model and ONNX Runtime are served by the viewer
  itself; no CDN, no telemetry, no network request carries image data.
- The model file is verified against its SHA-256 before use. A mismatch or a
  missing file disables the rail; the viewer keeps working.
- The extension reads pixel data from Cornerstone's cache (or loads it once with
  low priority) and always works on a copy, never on the viewer's buffer.
- Nothing is persisted: results live in memory per series and are dropped when
  the mode exits.
- The repository contains no images, DICOM files, patient data or credentials.
  Tests use a synthetic phantom.

---

## 9. Tests and build

```bash
# Unit tests (geometry, sampling, regions, label layout). Standalone, no install needed:
npm test

# Inside the OHIF monorepo the model test also runs ONNX Runtime Web
# and compares against reference predictions from ONNX Runtime (Python):
cd extensions/sneaky-peaky && pnpm test

# Production bundle (UMD + CSS + model asset in dist/):
pnpm run build
```

Tested with OHIF 3.13.19 (Cornerstone3D 5.6, onnxruntime-web 1.17.1) on
Chromium.

---

## Viewer limitations

- Stack viewports only. MPR and 3D views have no rail.
- One axial series per viewport. Mixed orientations, repeated phases in one
  series, and multi-frame (enhanced) CT are skipped.
- The rail lines up with OHIF's default scrollbar (`viewportScrollbar.variant`
  not `legacy`). For other scrollbars, adjust `--sp-track-inset` and
  `--sp-scrollbar-width` in CSS.
- Accuracy is limited (see the model card): landmark centres are typically
  within a few centimetres, and the aortic bifurcation is the least reliable.

---

* **Author**: Nick Hermans UZ Leuven
* **Package**: `@ohif/extension-sneaky-peaky` (OHIF v3)

## License

MIT, see [LICENSE](./LICENSE). The code and the model weights are by
Nick Hermans UZ Leuven and covered by the same licence; see
[MODEL_CARD.md](./MODEL_CARD.md).

> This software is provided "as is", without warranty of any kind. It is not a
> medical device and must not be used for diagnosis or treatment decisions.
