# Censor Station

Local desktop-style web app for reviewing images, detecting sensitive areas, applying censorship, and optimizing files without modifying the originals.

![Censor Station preview](docs/censor-station-preview.png)

## Features

- Automatic and manual censorship.
- Desktop frame tracking: propagate a painted or detected layer forward,
  backward, or both ways through the same animation, with undo and cancellation.
- GIF support: every frame queues as an image; analysis fills detections and
  the final GIF keeps original timing, loop count, and untouched frames.
- Pixelate, blur, black-line, and white-glow modes.
- Image-by-image review before saving.
- Local optimization with PNG, WebP, and JPEG.
- Spanish, English, Japanese, and Chinese interface.

## Requirements

- Node.js 20.19 or newer.
- Python 3.10 or newer for detection and optimization.
- `nsfw-anime-xl-x1280.pt` in `models/` for automatic detection.

## Detection model

Automatic detection uses the `nsfw-anime-xl-x1280.pt` checkpoint published by [01miku on Hugging Face](https://huggingface.co/01miku/anime-nsfw-segm-yolo26). Download the [checkpoint file](https://huggingface.co/01miku/anime-nsfw-segm-yolo26/resolve/main/nsfw-anime-xl-x1280.pt) and place it in the `models/` directory.

Credit: 01miku. The local checkpoint matches the published file by SHA-256. The model card lists an MIT license, while the embedded Ultralytics checkpoint metadata lists AGPL-3.0; review the upstream terms before redistributing the weights.

## Run the desktop version

On Windows:

```powershell
.\start_censor_station.bat
```

Or from a terminal:

```powershell
npm install
npm start
```

Open `http://127.0.0.1:4173` in your browser.

## Web version

The same interface can run as a static web app without the Node/Python server.
The browser detector uses the ONNX export of the model with WebGPU when available
and falls back to WebAssembly. Image optimization also runs in the browser; when
folder writing is unavailable, multiple optimized files are downloaded as a ZIP.
Folder selection uses the File System Access API when available and a browser
file-list fallback otherwise. Browsers without folder write permissions use ZIP
downloads instead of modifying the originals.

Build the static version with:

```powershell
npm run build:web
npm run preview -- --host 127.0.0.1 --port 4174
```

`build:web` sets `VITE_APP_MODE=web`, skips the local server endpoints, and
removes `dist/models` from the build. The 241 MB ONNX model must be served from
Hugging Face or another CDN; set `VITE_WEB_MODEL_URL` to override the default.
The output in `dist/` is the directory to upload to Cloudflare Pages, Netlify,
Vercel, or any static host.

On Windows, you can also double-click `start_censor_station_web.bat`. It installs
dependencies when needed, builds the static web version, and keeps the preview
server open at `http://127.0.0.1:4174`.

For local development, export the model into `public/models/`:

```powershell
python -m pip install -r requirements-web-export.txt
python -m tools.python.export_web_model --output public/models
npm run build
```

The ONNX file is intentionally ignored because it is large. The default web
build loads the versioned export from the public [Hugging Face model repository](https://huggingface.co/negativemeta/censor-station-web-model).
You can override it with `VITE_WEB_MODEL_URL` during the Vite build to use a
same-origin copy or another CDN. `VITE_API_BASE` is reserved for a future
backend; with it unset, the local build uses same-origin `/api` routes and the
web build never calls them.

The desktop version remains the full local fallback for folder-based processing
and Python-powered optimization.

To compare the browser-oriented export with the Python checkpoint on the
included test asset:

```powershell
python -m tools.python.validate_web_model
```

## Privacy

Processing runs locally. Original images are never overwritten.

## GIF censorship

### Desktop layer propagation

Select any animation frame, paint a missing area or select an existing layer,
then use **Frame tracking / Propagate layer** in the layers panel. Choose a frame
range and forward, backward, or both directions. **Follow motion** estimates
translation, rotation, and scale, including painted and erased brush strokes.
**Fixed position** copies the same area unchanged.

The desktop build uses Python OpenCV optical flow when the local server is
available; the static web build uses the bundled browser tracker. Both return
the same result shape and power the same review/undo flow. The browser tracker
is a sparse patch-matching implementation: it works best with visible texture
and moderate motion, and it stops on the first frame that cannot be matched
reliably. There is no server upload in the web build.

The source frame stays unchanged and existing layers in other frames are kept.
Updated frames return to pending review. Tracking stops independently in each
direction when matches become unreliable and marks the first failed frame in
the queue. Correct that frame and propagate again over the remaining range.
**Undo propagation** removes the layers added by the latest run for that animation;
other layers stay intact. Cancellation keeps completed additions, which can be
reviewed or undone. Re-running adds layers; undo a previous run if replacing it.

**Snap to analyzed detections** (enabled by default) re-fits each propagated
outline to the detection on the target frame that overlaps it best by shape
(rasterized polygon IoU, not bounding boxes). The class label only breaks
near-ties: a detection that fits clearly worse never wins because of its label.
A missing or unrelated detection falls back to motion tracking instead of
jumping to the wrong region. This is the most reliable way to stop drift on
long animations; the desktop tracker also tries an anchor-guided outline and an
edge-snapped outline when no detection is available.

Install Python dependencies with `python -m pip install -r requirements.txt` only
for the desktop build. The static web build has no Python dependency. Optical
flow works best on small movements with visible texture; occlusions and abrupt
pose changes require manual corrections in both builds.

GIFs are expanded into full-canvas frames on load; every frame queues as a
pending image (labeled `name · f3` with a `GIF 3/24` status) and the Analyze
buttons fill in detections like still images. Approve the frames you want
censored and the app reassembles the animation with the original per-frame
delays, loop count, and untouched frames preserved. GIFs are capped at 300
frames per file.

- Desktop: extraction runs on the server with Pillow. Assembly uses the
  `gifski` CLI binary (AGPL-3.0+, https://gif.ski) when it is installed and
  the frame delays are uniform (`--fps` only supports one rate), otherwise
  Pillow preserves the exact timing. Install it with `brew install gifski`,
  `cargo install gifski`, or your system package manager.
- Web: decoding uses `gifuct-js`; assembly uses the browser build of gifski
  (`gifski-wasm`, AGPL-3.0+) with `gifenc` (MIT) as a fallback. The wasm
  encoder runs in the main thread, so very long animations take longer than
  the desktop binary but keep gifski's palette and temporal dithering quality.
  When the desktop server is reachable it is preferred for extraction and
  assembly; otherwise the browser pipeline takes over automatically.
