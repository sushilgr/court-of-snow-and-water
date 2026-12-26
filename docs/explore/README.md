# Walk the court

[Enter the courtyard](https://sushilgr.github.io/court-of-snow-and-water/explore/) · [Follow the camera](https://sushilgr.github.io/court-of-snow-and-water/explore/?tour&scope) · [Compare the fountain](https://sushilgr.github.io/court-of-snow-and-water/explore/?compare=168)

Follow the route, or step away at any point and walk up to the fountain, out onto the balcony or through the galleries. The six viewpoints in the menu double as color references. Drag the vertical seam to compare the graded Resolve still on the left with the live render on the right.

| Control | Action |
| --- | --- |
| Drag | Look around, or leave the guided camera |
| WASD | Walk and strafe. Hold Shift to walk faster |
| Arrow keys | Walk forward or back and turn |
| Page Up / Page Down | Tilt the camera |
| Touch | Drag the left circle to walk and a second finger to look |
| Space / E | Pause or play the route / switch between guided and free movement |
| 1–6 | Visit a viewpoint, or switch references while comparing |
| V | Toggle the guided camera between the original 21∶9 framing and a full window |
| C | Open or close the Resolve comparison |
| M / F / H | Toggle ambience, fullscreen or controls |
| ? / Esc | Open settings / close a panel or return to the title |

## From the stage to the browser

The browser edition uses the courtyard's Houdini USD geometry, the Unreal lighting, the fountain simulation and the camera track from *Walk the Court*. A custom WebGPU renderer runs on the visitor's device. The background uses a depth grid and six overlapping views of the Unreal landscape. Much of the indirect light and shadow is baked onto the mesh. Wind, water, airborne leaves, material detail, viewpoint and grading update at runtime. The distant weather and lighting cannot be freely relit.

On desktop, 2.88 million courtyard triangles are joined by 471,021 triangles of free-standing trees and palms. The clean background was rendered with those plants hidden. A further 59 Unreal views supply lighting for the branches. The original twig atlas, changes of season and wind weights give the nearer trees their silhouette against the mountains. The compact version uses 1.82 million triangles and includes the trees in the distant landscape.

WebAssembly decodes the mesh and changing water topology, evaluates camera motion, handles collisions, rejects out-of-view geometry and blends the color correction. The fountain uses the *Velvet* FLIP cache from the final Unreal level. Its desktop surface has 42,500 triangles per source frame, with separate spray, mist and ripples. The shader samples the arcade at two heights and blends reflections as the water falls. With guided camera blur enabled, the desktop WebGPU renderer advects each bracketing mesh to three moments during the shutter interval. The free camera, compact edition and WebGL renderer use one sample per bracketing mesh.

The scene and a short water loop load first, approximately 40 MB on desktop or 21 MB on compact devices. A worker loads the rest of the five-second loop, including eight frames for the overlap, in the background. Data Saver can keep the shorter loop. The sound button enables the original procedural water and garden ambience.

The guided camera follows the 1,128 source poses at the saved timeline's 75% playback speed. This takes about 63 seconds. The original 47-second film remains in the [breakdown](../index.html). The render rate is independent of both timelines. Select **Guided walk in 21∶9** to see the same framing as the grade. Stepping into free navigation fills the window again.

## Color and playback

The reference is the saved DaVinci Wide Gamut / Intermediate timeline viewed through its Rec.709 Gamma 2.4 output. A 16³ lookup and smoothly blended exposure and color corrections fit the browser rendering to the display-referred frames. Exposure and color vary smoothly with camera position and direction. Comparison stills are only displayed in the split view.

Light on the carved plaster, tile, palm trunks and distant trees changes differently through the grade. To preserve those differences, 83 matching views supplied local color and contrast measurements for a 107 × 55 × 127 grid. The shader reconstructs the visible surface from camera depth and interpolates the correction in courtyard coordinates. At the horizon it looks up the correction by viewing direction. This keeps the light on a column as you walk past it. The compressed grid adds about 0.5 MB.

The **Film grain** control reproduces the fine variation measured in the three color channels of the grade. It holds steady when paused or with reduced motion. Select **Before grade** to bypass the look. Enable **Frame rate** to check performance and internal resolution.

Use **C** to check one of six saved compositions. The moving water, leaves, clouds and distant highlights can differ from the film. This is a display-referred approximation of the saved grade.

The renderer targets 60 fps using adaptive resolution. Performance depends on the graphics hardware, display refresh rate, thermal state and browser. Touch devices and low-memory devices get a smaller mesh and texture set. The player also supports WebGL 2 if a WebGPU adapter is unavailable. If neither backend is usable, the title screen links to the film.

## Local preview

Serve the parent `docs` directory over localhost or HTTPS. The checked-in WebAssembly module is ready to run. From the repository root, run

```sh
python3 -m http.server 8000 --bind 127.0.0.1 --directory docs
```

Open [the local player](http://127.0.0.1:8000/explore/). To rebuild the kernel with a Clang installation that supports wasm32 and wasm-ld, run

```sh
cd docs/explore
clang --target=wasm32-unknown-unknown -ffreestanding -fno-builtin -nostdlib -O3 \
  -Wl,--no-entry -Wl,--export-memory -Wl,--strip-all \
  -o court.wasm source/court.c
```

The browser assets are self-contained. The compact geometry was prepared with [meshoptimizer](https://github.com/zeux/meshoptimizer). The landscape adapts MDT05 data from the Instituto Geográfico Nacional de España under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). See the [terrain and production credits](../Credits.txt).
