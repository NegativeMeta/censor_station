import { useState } from "preact/hooks";
import { HelpTip } from "./HelpTip.jsx";
import { globalChipText, globalChipVisible, globalEnabled, globalScopeText, selectedBadge, activeStyle, globalMaskPaddingValue, paddingValue, brushSizeValue, thresholdValue, scanLevelValue, scanLevelLabel, maskThresholdValue, maskInsetValue, gifTargetValue } from "../signals.js";

// Preact rewrites a range input's value whenever the rendered value differs from
// the DOM one, which snapped sliders back mid-drag. Binding each slider to the
// same signal its input handler updates keeps both sides equal, so no write
// happens while dragging.
function sliderNumber(signal, fallback) {
  const parsed = Number.parseInt(signal.value, 10);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function Accordion({ id, title, titleKey, children, className = "" }) {
  const [open, setOpen] = useState(false);
  return (
    <section id={id} className={`settings-accordion${open ? " open" : ""}${className ? ` ${className}` : ""}`}>
      <button
        type="button"
        className="settings-section-heading accordion-trigger"
        aria-expanded={open}
        aria-controls={`${id}-panel`}
        onClick={() => setOpen((value) => !value)}
      >
        <span className="eyebrow" data-i18n={titleKey}>{title}</span>
        <span className="accordion-chevron" aria-hidden="true">▾</span>
      </button>
      <div className="accordion-panel" id={`${id}-panel`} aria-hidden={!open}>
        <div className="accordion-panel-inner">{children}</div>
      </div>
    </section>
  );
}

function GlobalApplyToggle() {
  const on = globalEnabled.value;
  const toggle = () => {
    const next = !on;
    const checkbox = document.getElementById("global-enabled");
    if (checkbox) {
      checkbox.checked = next;
      checkbox.dispatchEvent(new Event("change", { bubbles: true }));
    }
  };
  return <>
    <input id="global-enabled" type="checkbox" hidden checked={on} onChange={() => {}} />
    <div className={`global-scope${on ? " is-on" : ""}`}>
      <div className="global-scope-copy">
        <strong className="censor-settings-label" data-i18n="global.title">GLOBAL</strong>
        <span id="global-scope-count" className="global-scope-count">{globalScopeText.value}</span>
      </div>
      <button id="global-toggle" type="button" className={`global-switch${on ? " is-on" : ""}`}
        role="switch" aria-checked={on} aria-label="GLOBAL" data-i18n-title="global.help"
        title="Enable it to apply the current layer style to the whole queue and to new layers. Brush strokes and drawn areas stay untouched."
        onClick={toggle}>
        <span className="global-switch-track" aria-hidden="true"><span className="global-switch-thumb" /></span>
        <span id="global-switch-state" className="global-switch-state">{on ? "ON" : "OFF"}</span>
      </button>
    </div>
  </>;
}

export function SettingsPanel() {
  return <aside className="settings card">
    <div className="panel-heading"><div className="panel-title-row"><h2 data-i18n="layers.title">SETTINGS</h2><span id="global-mode-chip" className="global-mode-chip" hidden={!globalChipVisible.value}>{globalChipText.value}</span></div><span id="selected-badge" className="selection-badge">{selectedBadge.value || "Ninguna"}</span></div>
    <div className="settings-body">
      <Accordion id="layers-accordion" titleKey="layers.stack" title="LAYER STACK">
        <div id="layer-list" className="layer-list empty-state" data-i18n="layers.empty">Analiza una imagen para crear capas.</div>
        <div className="selection-actions"><button id="add-box" className="button secondary" data-i18n-title="layers.add" disabled><span className="button-icon icon-plus" aria-hidden="true" /><span className="button-label" data-i18n="layers.add">Añadir capa</span></button><button id="delete-box" className="button ghost-danger" data-i18n-title="layers.delete" disabled><span className="button-icon icon-trash" aria-hidden="true" /><span className="button-label" data-i18n="layers.delete">Eliminar</span></button></div>
      </Accordion>

      <Accordion id="censor-settings" titleKey="censor.settings" title="CENSOR SETTINGS">
      <div id="options" className="censor-settings-group">
        <label className="field-label censor-settings-label" data-i18n="controls.optionsTitle">OPTIONS</label>
        <div className="field-row"><label className="field-label" htmlFor="padding" data-i18n="controls.padding">Margen de seguridad</label><output id="padding-value">{paddingValue.value}</output></div>
        <input id="padding" type="range" min="0" max="60" value={sliderNumber(paddingValue, 8)} disabled />
        <div className="field-row"><label className="field-label" htmlFor="global-mask-padding" data-i18n="controls.globalMaskPadding">Margen extra global</label><output id="global-mask-padding-value">{globalMaskPaddingValue.value}</output></div>
        <input id="global-mask-padding" type="range" min="0" max="60" value={sliderNumber(globalMaskPaddingValue, 0)} />
        <div className="field-row"><label className="field-label" htmlFor="brush-size" data-i18n="controls.brushSize" data-i18n-title="controls.brushHelp" title="Left click paints censorship; if there are no layers, the first click creates one automatically. Right click erases inside the selected area.">Tamaño del pincel</label><output id="brush-size-value">{brushSizeValue.value}</output></div>
        <input id="brush-size" type="range" min="4" max="120" value={sliderNumber(brushSizeValue, 24)} disabled />
        <div className="field-row"><span className="field-label-row"><label className="field-label" htmlFor="threshold" data-i18n="controls.threshold">Umbral automático</label><HelpTip textKey="controls.thresholdHelp" label="Ayuda sobre el umbral automático">¿Se le escapa alguna zona? Baja el umbral. ¿Marca de más? Súbelo.</HelpTip></span><output id="threshold-value">{thresholdValue.value}</output></div>
        <input id="threshold" type="range" min="10" max="90" value={sliderNumber(thresholdValue, 25)} />
        <div className="field-row"><span className="field-label-row"><label className="field-label" htmlFor="scan-level" data-i18n="controls.scanLevel">Intensidad del escaneo</label><HelpTip textKey="controls.scanLevelHelp" label="Ayuda sobre la intensidad del escaneo">Rápido mira la imagen una sola vez. Equilibrado también se acerca a las zonas dudosas. A fondo revisa cada rincón: tarda más y puede marcar cosas que estaban bien.</HelpTip></span><output id="scan-level-value">{scanLevelLabel.value}</output></div>
        <input id="scan-level" type="range" min="1" max="3" step="1" value={sliderNumber(scanLevelValue, 2)} />
        <div hidden>
          <div className="field-row"><span className="field-label-row"><label className="field-label" htmlFor="mask-threshold" data-i18n="controls.maskThreshold">Precisión del contorno</label><HelpTip textKey="controls.maskThresholdHelp" label="Ayuda sobre la precisión del contorno">Ajusta el borde más al cuerpo. Después vuelve a analizar para verlo.</HelpTip></span><output id="mask-threshold-value">{maskThresholdValue.value}</output></div>
          <input id="mask-threshold" type="range" min="45" max="90" value={sliderNumber(maskThresholdValue, 90)} />
          <div className="field-row"><span className="field-label-row"><label className="field-label" htmlFor="mask-inset" data-i18n="controls.maskInset">Ajuste interior</label><HelpTip textKey="controls.maskInsetHelp" label="Ayuda sobre el ajuste interior">Recorta un poco el borde de la zona automática para no tapar de más.</HelpTip></span><output id="mask-inset-value">{maskInsetValue.value}</output></div>
          <input id="mask-inset" type="range" min="0" max="4" step="1" value={sliderNumber(maskInsetValue, 1)} />
        </div>
      </div>
      <div id="censor-parts" className="censor-settings-group">
        <span className="field-label-row"><label className="field-label censor-settings-label" data-i18n="classes.title">Partes a censurar</label><HelpTip textKey="classes.help" label="Ayuda sobre las partes a censurar">Elige qué partes quieres que se detecten. Puedes cambiarlo cuando quieras.</HelpTip></span>
        <div id="class-options" className="check-grid" />
      </div>
      <div id="censor-type" className="censor-settings-group">
        <label className="field-label censor-settings-label" data-i18n="censor.type">CENSOR TYPE</label>
        <label className="field-label" htmlFor="style-select" data-i18n="censor.style">Estilo de la selección</label>
        <div className="style-cards" role="group" data-i18n-aria-label="censor.style">
          <button type="button" className={`style-card style-pixel${activeStyle.value === "pixelate" ? " active" : ""}`} data-style-button="pixelate"><span className="style-icon button-icon icon-pixel" aria-hidden="true" /><strong data-i18n="censor.pixelate">PIXELATE</strong><b>+</b></button>
          <button type="button" className={`style-card style-blur${activeStyle.value === "blur" ? " active" : ""}`} data-style-button="blur"><span className="style-icon button-icon icon-blur" aria-hidden="true" /><strong data-i18n="censor.blur">BLUR</strong><b>+</b></button>
          <button type="button" className={`style-card style-lines${activeStyle.value === "lines" ? " active" : ""}`} data-style-button="lines"><span className="style-icon button-icon icon-lines" aria-hidden="true" /><strong data-i18n="censor.lines">LÍNEAS</strong><b>+</b></button>
          <button type="button" className={`style-card style-glow${activeStyle.value === "glow-white" ? " active" : ""}`} data-style-button="glow-white"><span className="style-icon button-icon icon-glow" aria-hidden="true" /><strong data-i18n="censor.glowWhite">BLANCO GLOW</strong><b>+</b></button>
        </div>
        <select id="style-select" className="select style-select-hidden" disabled aria-hidden="true" tabIndex={-1}>
          <option value="pixelate" data-i18n="censor.pixelateOption">Píxeles</option><option value="blur" data-i18n="censor.blurOption">Desenfoque</option><option value="lines" data-i18n="censor.linesOption">Múltiples líneas negras</option><option value="glow-white" data-i18n="censor.glowWhiteOption">Blanco resplandeciente</option>
        </select>
        <details className="tracking-options">
          <summary data-i18n="tracking.advanced">Advanced</summary>
          <section id="style-advanced" className="style-advanced" hidden aria-live="polite" />
        </details>
      </div>
      <div id="global-settings" className="censor-settings-group">
        <GlobalApplyToggle />
      </div>
      </Accordion>

      <Accordion id="tracking-controls" titleKey="tracking.title" title="FRAME TRACKING" className="tracking-accordion">
        <span className="field-label-row"><HelpTip textKey="tracking.help" label="Ayuda sobre el seguimiento de frames">Lleva la zona marcada al resto de fotogramas y deja que se ajuste sola. Revisa el resultado.</HelpTip></span>
        <label className="field-label" htmlFor="tracking-mode" data-i18n="tracking.mode">Mode</label>
        <select id="tracking-mode" className="select">
          <option value="auto" data-i18n="tracking.modeAuto">Precise (SAM 2)</option>
          <option value="fast" data-i18n="tracking.modeFast">Fast</option>
          <option value="interactive" data-i18n="tracking.modeInteractive">Interactive</option>
          <option value="fixed" data-i18n="tracking.fixed">Fixed position</option>
        </select>
        <label className="field-label" htmlFor="tracking-direction" data-i18n="tracking.direction">Direction</label>
        <select id="tracking-direction" className="select"><option value="both" data-i18n="tracking.both">Both directions</option><option value="forward" data-i18n="tracking.forward">Forward</option><option value="backward" data-i18n="tracking.backward">Backward</option></select>
        <div className="tracking-range"><label><span data-i18n="tracking.start">First frame</span><input id="tracking-start" type="number" min="1" defaultValue="1" /></label><label><span data-i18n="tracking.end">Last frame</span><input id="tracking-end" type="number" min="1" defaultValue="1" /></label></div>
        <details className="tracking-options">
          <summary data-i18n="tracking.advanced">Advanced</summary>
          <label className="global-toggle"><input id="tracking-all" type="checkbox" /><span className="field-label" data-i18n="tracking.all">Track all visible layers</span></label>
          <label className="global-toggle"><input id="tracking-keyframe" type="checkbox" /><span className="field-label" data-i18n="tracking.keyframe">Protect as keyframe</span></label>
          <label className="global-toggle"><input id="tracking-snap" type="checkbox" defaultChecked /><span className="field-label" data-i18n="tracking.snapDetections">Snap to analyzed detections</span></label>
        </details>
        <button id="tracking-skip" className="button secondary" disabled hidden data-i18n="tracking.skipFrame">Skip frame</button>
        <button id="tracking-interactive-start" className="button secondary" disabled data-i18n="tracking.interactiveStart">Start</button>
        <button id="tracking-interactive-stop" className="button ghost-danger" disabled hidden data-i18n="tracking.interactiveStop">Stop interactive</button>
        <button id="tracking-undo" className="button ghost-danger" disabled data-i18n="tracking.undo">Undo propagation</button>
        </Accordion>

      <output id="model-status" className="model-status" aria-live="polite">
        <span>SAM 2</span><span id="sam-status" />
        <span>ONNX</span><span id="onnx-status" />
      </output>
      <dialog id="tracking-dialog" className="tracking-dialog" aria-labelledby="tracking-title">
        <h2 id="tracking-title" data-i18n="tracking.title">FRAME TRACKING</h2>
        <div className="tracking-meter" id="tracking-meter" data-state="idle" style={{ "--progress": 0 }}>
          <div className="tracking-meter-track" aria-hidden="true"><i id="tracking-meter-fill" /></div>
          <p id="tracking-progress-text" aria-live="polite" />
        </div>
        <button id="tracking-cancel" className="button secondary" data-i18n="analysis.cancel">Cancel</button>
      </dialog>

      <Accordion id="gif-export" titleKey="gif.export" title="GIF EXPORT">
        <div className="field-row"><span className="field-label-row"><label className="field-label" htmlFor="gif-target-size" data-i18n="gif.target">Target file size</label><HelpTip textKey="gif.targetHelp" label="Ayuda sobre el tamaño objetivo del GIF">0 mantiene el tamaño original. Si pones un límite, se prueban tamaños más pequeños sin quitar fotogramas.</HelpTip></span><output id="gif-target-size-value">16 MB</output></div>
        <input id="gif-target-size" type="range" min="0" max="100" step="1" value={gifTargetValue.value} />
        <p id="gif-export-result" className="help" aria-live="polite" />
      </Accordion>

    </div>
    <div className="review-actions settings-actions"><button id="reject" className="button danger-outline" data-i18n-title="actions.reject" data-i18n-aria-label="actions.reject" disabled><span className="button-icon icon-reject" aria-hidden="true" /><span className="button-label" data-i18n="actions.rejectShort">Rechazar</span></button><button id="approve" className="button approve" data-i18n-title="actions.approve" data-i18n-aria-label="actions.approve" disabled><span className="button-icon icon-approve" aria-hidden="true" /><span className="button-label approve-line">-----</span></button></div>
  </aside>;
}
