# Censor Station

Local desktop-style web app for reviewing images, detecting sensitive areas, applying censorship, and optimizing files without modifying the originals.

![Censor Station preview](docs/censor-station-preview.png)

## Features

- Automatic and manual censorship.
- Shared tracking for GIF and MP4 frames with four modes, protected keyframes,
  multi-layer propagation and grouped undo.
- GIF support: every frame queues as an image; analysis fills detections and
  the final GIF keeps original timing, loop count, and untouched frames.
- Pixelate, blur, black-line, and white-glow modes.
- Image-by-image review before saving.
- Local optimization with PNG, WebP, and JPEG.
- Spanish, English, Japanese, and Chinese interface.

## Requirements

- Node.js 20.19 or newer.
- A browser with WebGPU or WebAssembly support.
- Optional Python 3.10+ environment for the desktop fallback services.

## Detection model

Both builds run ONNX detection in an isolated browser worker. The optional
Python detector uses the [01miku checkpoint](https://huggingface.co/01miku/anime-nsfw-segm-yolo26/resolve/main/nsfw-anime-xl-x1280.pt)
in `models/`. Install its dependencies with `python -m pip install -r requirements.txt`.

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

Open `http://127.0.0.1:4173` in your browser. Node serves the editor from
`dist/`. The default desktop configuration checks local ONNX files before
downloading missing weights into `models/cache/`. Files are checked against
the expected length and SHA-256 digest. Use the following commands to prepare
all five files online and then verify them without network access.

```powershell
npm run models:prepare
npm run models:prepare -- --offline
```

Once dependencies, the desktop build and the weights are present, run
`node server.mjs` offline. Leave `VITE_WEB_MODEL_URL` unset for local inference.
**Unload models** frees active sessions and keeps the weights on disk.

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
npm run preview:web -- --host 127.0.0.1 --port 4174
```

Deploy only `dist-web/`. The web build leaves `dist/` intact and excludes
local weights. It fetches the detector and SAM 2 from Hugging Face. Override
the detector URL with `VITE_WEB_MODEL_URL` at build time.

On Windows, you can also double-click `start_censor_station_web.bat`. It installs
dependencies when needed, builds the static web version, and keeps the preview
server open at `http://127.0.0.1:4174`.

Use `npm run dev:all` for desktop development with the API and model proxy.
The static build does not call the local server.

To compare the browser-oriented export with the Python checkpoint on the
included test asset:

```powershell
python -m tools.python.validate_web_model
```

## Privacy

The browser saves mask instructions and review progress in IndexedDB. Reopen
the original media in the same browser profile and origin to recover a draft.
The desktop and web preview ports have separate storage. Original media is
not saved in drafts. Clearing site data removes drafts.

## Tracking

Select a frame, paint a mask or select a layer and choose a mode.
**Precise** uses SAM 2. **Fast** follows translation between nearby frames.
**Interactive** advances after each painted frame. **Fixed position** copies
the outline without snapping it to detections.

Under **Advanced**, choose **Track all visible layers** to follow each visible
layer in sequence within one operation. This keeps SAM memory separate
between subjects. A failed pass stops the operation for review. Undo rolls
back the whole operation, including outlines replaced by a retry.

Painting on a propagated mask protects it as a keyframe. You can also toggle
protection under **Advanced**. When a pass reaches that frame it keeps the
correction and follows it from there, in the selected direction. This is a
restart from the corrected outline, without interpolation between endpoints.

**Snap to analyzed detections** can align a track with an overlapping automatic
detection. Other propagated layers are excluded. Review rapid motion, scene
changes and occlusions before export.

## GIF export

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
  The static version always runs in the browser. Desktop falls back to this
  browser pipeline if its server codecs are unavailable.
