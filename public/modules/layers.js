export function createLayerView({ state, t, list, getItem, paintThumbnail, onSelect, onVisibility }) {
  const rows = new WeakMap();

  function layerName(box, index) {
    return `${t("layers.layer")} ${index + 1}`;
  }

  function detectedPartName(box) {
    const className = String(box.class || "").trim();
    if (!className) return "";
    const key = `class.${className}`;
    const translated = t(key);
    return translated === key ? className.replace(/\b\w/g, (character) => character.toUpperCase()) : translated;
  }

  function visibilityIcon(hidden) {
    return `<svg class="layer-eye-icon ${hidden ? "is-hidden" : "is-visible"}" viewBox="0 0 32 24" shape-rendering="crispEdges" aria-hidden="true"><path fill="currentColor" d="M10 4h12v2h4v2h3v3h2v2h-2v3h-3v2h-4v2H10v-2H6v-2H3v-3H1v-2h2V8h3V6h4zm1 3v2H7v2H5v2h2v2h4v2h10v-2h4v-2h2v-2h-2V9h-4V7z"/><path fill="currentColor" d="M13 8h6v2h2v4h-2v2h-6v-2h-2v-4h2z"/><path fill="#ffe7fc" d="M13 9h2v2h-2z"/>${hidden ? '<path fill="#100719" stroke="currentColor" stroke-width="2" d="M3 2h3v3h3v3h3v3h3v3h3v3h3v3h6v2h-9v-3h-3v-3h-3v-3H9v-3H6V7H3z"/>' : ""}</svg>`;
  }

  function signature(box, index) {
    return [index, box.mode, box.visible, box.padding, state.globalMaskPadding, box.maskInset, box.manualBlank, box.brushEdits?.length || 0, box.polygon?.length || 0].join("|");
  }

  function createRow() {
    const node = document.createElement("div");
    node.className = "layer-row";
    node.innerHTML = `
      <button type="button" class="layer-select" data-layer-select="0" aria-pressed="false">
        <canvas class="layer-mini-thumb" width="84" height="84" data-layer-thumb="0" aria-hidden="true"></canvas>
        <span class="layer-copy"><strong></strong><small></small><em class="layer-part"></em></span>
      </button>
      <button type="button" class="layer-visibility" data-layer-visibility="0"></button>`;
    node._select = node.querySelector("[data-layer-select]");
    node._thumb = node.querySelector("[data-layer-thumb]");
    node._name = node.querySelector(".layer-copy strong");
    node._kind = node.querySelector(".layer-copy small");
    node._part = node.querySelector(".layer-part");
    node._visibility = node.querySelector("[data-layer-visibility]");
    node._select.addEventListener("click", () => onSelect(Number(node._select.dataset.layerSelect)));
    node._visibility.addEventListener("click", (event) => {
      event.stopPropagation();
      onVisibility(Number(node._visibility.dataset.layerVisibility));
    });
    return node;
  }

  function updateRow(node, box, index) {
    const selected = index === state.selected;
    const hidden = box.visible === false;
    const mode = ["pixelate", "blur", "lines", "black", "glow-white", "white"].includes(box.mode) ? box.mode : "pixelate";
    node._select.dataset.layerSelect = String(index);
    node._select.classList.toggle("active", selected);
    node._select.setAttribute("aria-pressed", String(selected));
    node._select.setAttribute("aria-label", layerName(box, index));
    node._thumb.dataset.layerThumb = String(index);
    node._thumb.className = `layer-mini-thumb mode-${mode}`;
    node._name.textContent = layerName(box, index);
    node._kind.textContent = t(box.source === "manual" ? "layers.manual" : "layers.auto");
    node._part.textContent = box.source === "manual" ? "" : detectedPartName(box);
    node._part.hidden = box.source === "manual";
    node._visibility.dataset.layerVisibility = String(index);
    node._visibility.classList.toggle("off", hidden);
    const action = t(hidden ? "layers.show" : "layers.hide");
    node._visibility.title = action;
    node._visibility.setAttribute("aria-label", action);
    node._visibility.setAttribute("aria-pressed", String(!hidden));
    if (node._visibility.dataset.hidden !== String(hidden)) {
      node._visibility.innerHTML = visibilityIcon(hidden);
      node._visibility.dataset.hidden = String(hidden);
    }
  }

  function renderThumbnails(item) {
    if (!item?.image) return;
    document.querySelectorAll("[data-layer-thumb]").forEach((target) => {
      const index = Number(target.dataset.layerThumb);
      const box = item.detections[index];
      if (!box) return;
      const current = signature(box, index);
      if (target.dataset.signature === current) return;
      paintThumbnail(target, item.image, box);
      target.dataset.signature = current;
    });
  }

  function render() {
    const item = getItem();
    if (!item?.detections.length) {
      list.className = "layer-list empty-state";
      list.textContent = item?.analyzed ? t("layers.noDetections") : t("layers.empty");
      return;
    }
    if (list.classList.contains("empty-state")) list.textContent = "";
    list.className = "layer-list";
    const fragment = document.createDocumentFragment();
    item.detections.forEach((box, index) => {
      let node = rows.get(box);
      if (!node) {
        node = createRow();
        rows.set(box, node);
      }
      updateRow(node, box, index);
      fragment.append(node);
    });
    list.replaceChildren(fragment);
    renderThumbnails(item);
  }

  return { render, renderThumbnails };
}
