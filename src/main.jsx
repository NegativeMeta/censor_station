import { render } from "preact";
import { App } from "./App.jsx";
import * as uiSignals from "./signals.js";
import { createZip } from "./browserArchive.js";
import { decodeGif, encodeGif, isAnimatedGifBlob } from "./browserGif.js";
import { createWebDetector } from "./webDetector.js";
import { snapLayerToDetections } from "./trackingSnap.js";

window.__censorStationTracking = { snapLayerToDetections };

render(<App />, document.getElementById("app"));

// The controller remains legacy JavaScript for now, but receives the browser
// detector from the bundled application so desktop and web share the same UI.
window.__censorStationWebDetector = createWebDetector();
window.__censorStationArchive = { createZip };
window.__censorStationGif = { decodeGif, encodeGif, isAnimatedGifBlob };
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
