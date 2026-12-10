import { render } from "preact";
import { App } from "./App.jsx";
import * as uiSignals from "./signals.js";
import { createZip } from "./browserArchive.js";
import { decodeGif, encodeGif, encodeGifski, isAnimatedGifBlob } from "./browserGif.js";
import { createWebDetector } from "./webDetector.js";
import { createSam2Web } from "./sam2Web.js";
import { snapLayerToDetections } from "./trackingSnap.js";

window.__censorStationTracking = { snapLayerToDetections };

const appMode = import.meta.env.VITE_APP_MODE === "web" ? "web" : "local";
window.CENSOR_STATION_CONFIG = {
  mode: appMode,
  apiBase: import.meta.env.VITE_API_BASE || "",
  webModelUrl: import.meta.env.VITE_WEB_MODEL_URL || (appMode === "web" ? "" : "/models/nsfw-anime-xl-x1280.onnx"),
  ...(window.CENSOR_STATION_CONFIG || {}),
};

render(<App />, document.getElementById("app"));

// The controller remains legacy JavaScript for now, but receives the browser
// detector from the bundled application so desktop and web share the same UI.
window.__censorStationWebDetector = createWebDetector();
// SAM 2 in the browser: the controller is not bundled, so it reaches the
// ONNX Runtime sessions through the same window bridge as the detector.
window.__censorStationSam2 = createSam2Web();
window.__censorStationArchive = { createZip };
window.__censorStationGif = { decodeGif, encodeGif, encodeGifski, isAnimatedGifBlob };
window.__censorStationSignals = uiSignals;

// The controller stays isolated while the UI is migrated component by component.
// It is loaded only after Preact has created every DOM target it manages.
if (!window.__censorStationControllerLoaded) {
  window.__censorStationControllerLoaded = true;
  const controller = document.createElement("script");
  controller.type = "module";
  controller.src = "/app.js";
  controller.async = false;
  document.body.append(controller);
}
