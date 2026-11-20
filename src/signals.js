import { signal } from "@preact/signals";

// UI-only signals shared by the Preact shell and the legacy controller.
// The controller receives these through window.__censorStationSignals so both
// sides use exactly the same signal instances.
export const queueCount = signal(0);
export const itemCount = signal(0);
export const selectedBadge = signal("");
export const globalEnabled = signal(false);
export const activeStyle = signal("pixelate");
export const globalScopeText = signal("Sin capas todavía");
export const globalChipText = signal("GLOBAL");
export const globalChipVisible = signal(false);
