# Threadform — free 3D apparel studio

Place artwork on **real sewing patterns**, watch it on a **cloth-simulated 3D garment**, and export
**path-traced product photos, print-ready files, a spec sheet and 360° video** — all in the browser,
on your own GPU, with no accounts, credits or watermarks.

Threadform started as a study of [BlankBuilder](https://blankbuilder.app) (a paid 3D mockup tool)
and is an independent, original rebuild that goes further: garments are *drafted and simulated*
rather than shipped as fixed models, every size is graded, and everything BlankBuilder sells
(cloud renders, full-size print files, multiple projects) is free and runs locally.

![Threadform studio](docs/images/studio-dark.png)

## What it does

| | |
|---|---|
| **Real patterns** | Classic, oversized, crop and long-sleeve tees, a tank top and a crewneck sweatshirt, drafted from measurements and graded **XS–3XL**. Sleeve caps are solved to fit the armhole, as a pattern maker would. |
| **Cloth simulation** | Pieces are meshed (constrained Delaunay) and *virtually sewn* around an invisible mannequin by a position-based cloth solver in a Web Worker — mirror-symmetric, with rib bands that keep necklines, cuffs and waistbands in shape. Three poses: **hanger**, **ghost mannequin**, **flat lay**. |
| **True print size** | The 3D texture *is* the flat pattern, so a 25 cm print on the pattern is 25 cm on the garment and in the print file. |
| **Pattern editor** | Rulers in mm/cm/in, snapping to the centre line and classic chest positions, live "print size" and "distance below collar", inside prints (neck labels), artwork that continues across seams, all-over repeats. |
| **Design tools** | Images (drop/paste, one-click white-background removal, hue/saturation/contrast), text with 14 bundled fonts incl. Japanese and Arabic, arched text, outlines, shapes, blend modes, layers, undo/redo. |
| **Fabric** | 10 knit materials with procedural knit normal maps at real stitch size, solid or 5-stop gradients, colour blocking per piece, wrinkles. |
| **Studio** | Backdrop colours, 5 lighting presets, gobo shadow patterns (window, blinds, leaves, palms), hanger styles. |
| **Studio renders** | Path tracing with [three-gpu-pathtracer](https://github.com/gkjohnson/three-gpu-pathtracer) (WebGPU, WebGL fallback) + **Open Image Denoise**. Catalogue, square, story and banner sizes, transparent PNG/WebP. |
| **Exports** | Print files (PNG per piece at 150–300 DPI with the DPI written into the file + real-scale SVG cut pattern), PDF spec sheet, 360° MP4, colourway sets with a contact sheet, `.threadform` project files. |
| **Projects** | Unlimited designs autosaved in the browser (IndexedDB). |
| **Your brand** | Ships with the **BANKAI** brand kit (logos, the *First Release* print, brand colours) and three BANKAI templates: classic tee on a hanger, oversized *First Release* tee, crewneck sweatshirt. |

### Path-traced render (made on a laptop's integrated GPU)

<img src="docs/images/render-bankai-oversized.png" width="480" alt="Path-traced render of the BANKAI oversized tee">

### Exports: colourways and spec sheet

![Colourways contact sheet](docs/images/colourways.png)
![Spec sheet](docs/images/spec-sheet.png)

### Under the hood: the sewing simulation

Pieces start as a loose barrel around the mannequin, seams zip closed, arms lower from a T-pose,
and the cloth settles. Debug it live in `/drape-lab.html`.

![Sewing timeline](docs/images/sewing-timeline.png)

### Light theme and phone layout

![Light theme and mobile](docs/images/light-and-mobile.png)

## Run it

```bash
npm install
npm run dev        # http://127.0.0.1:9113  (live build log at /build-log.html)
npm test           # garment engine + export tests
npm run build      # static site in dist/
```

On Windows you can also double-click **`start-threadform.bat`** (or the *Threadform* Desktop shortcut): it builds once, starts a local server and opens the app — or just opens it if it's already running.

Studio renders use WebGPU when the browser supports it (Chrome / Edge); otherwise the WebGL
path tracer is used (the first render compiles shaders, which can take a minute).

## Project layout

```
src/garment     patterns (drafting + grading), mesher, body SDF, cloth solver, worker, 3D mesh
src/texture     atlas compositor, knit materials, gobo patterns
src/editor2d    canvas pattern editor
src/viewer3d    live three.js studio
src/render      path-traced studio renders (WebGPU / WebGL)
src/export      print files, spec sheet, video, colourways, projects
src/ui          React UI (inspector, dialogs, controls)
test/           node:test suites
tools/          build log, screenshot and render harnesses (Playwright)
```

## Roadmap

- **Hoodie** — the pattern (hood panels, split neckline, kangaroo-pocket patch) is drafted in
  `patterns.js` but not offered yet: a hood resting on the back needs cloth-to-cloth collision,
  which the solver doesn't have yet.
- Polo and jersey (V-neck) blocks, more poses, multi-language UI.

## Credits & licences

- Code: MIT (see `LICENSE`).
- BANKAI logos and the *First Release* artwork in `public/brand/bankai` are © BANKAI and are **not** covered by the MIT licence.
- Open Image Denoise weights (`public/oidn`): Apache 2.0, © Intel.
- Fonts via Fontsource: SIL Open Font License.
- three.js, three-gpu-pathtracer, three-mesh-bvh, Delaunator, Constrainautor, jsPDF, JSZip: MIT.
