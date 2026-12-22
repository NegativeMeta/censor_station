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
export const globalMaskPaddingValue = signal("0 px");
export const paddingValue = signal("8 px");
export const brushSizeValue = signal("24 px");
export const thresholdValue = signal("25%");
export const scanLevelValue = signal(2);
export const scanLevelLabel = signal("Equilibrado");
export const maskThresholdValue = signal("90%");
export const maskInsetValue = signal("1 px");
export const gifTargetValue = signal(16);
export const trackingSummary = signal("");
